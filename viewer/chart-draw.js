// Charts drawn as SVG text: bar (upright bars), column (bars across), line, area, stacked bars, pie and scatter. Used by
// sheets (sheet-chart.js reads the cells) and docs (doc-art.js reads a chart block). In a bar or a stacked chart a series with
// line: true is a line over the bars, a target say. No DOM and no imports, so it runs in
// Node and in the browser. Axis steps are round numbers (1, 2, 2.5, 5 times a power of ten).

export const PALETTE = ["#3d6df2", "#f08c3a", "#1fa67a", "#9b5de5", "#e5484d", "#14a3b8", "#c99a12", "#7c8aa5",
  "#5a9bd0", "#a5520e", "#7ba428", "#d16ba5", "#8f2438", "#0b6e68", "#8a6a4a", "#5b4a9c"];
// A deck's colours for a chart's series: its accent first, then ours (a deck in our first look gets PALETTE as it was).
export function deckColours(accent) {
  const a = /^#[0-9a-f]{6}$/i.test(String(accent || "").trim()) ? String(accent).trim().toLowerCase() : null;
  return a ? [a, ...PALETTE.slice(1).filter((c) => c !== a)] : PALETTE.slice();
}
// The colours a chart's series are drawn in: its own (somebody picked them), the deck's when it follows the deck (deck:
// a slide's chart made since charts follow the deck's look, or drawn again in a new look), else ours as they were.
export const seriesColours = (spec, look = {}) => (Array.isArray(spec?.colours) && spec.colours.length ? spec.colours : spec?.deck && look?.accent ? deckColours(look.accent) : null);
// How the lines of a line chart are drawn when chart.dashes asks for it, so that they differ by more than their colour.
export const DASHES = ["", "7 4", "2 3.5", "11 4 2 4"];
// Excel's and Google Sheets' names: what is kept as "bar" stands up (a Column chart), "column" lies across (a Bar chart).
// The kept names stay as they are, so a chart made before draws the same everywhere.
export const CHART_LABELS = { bar: "Column", line: "Line", stacked: "Stacked column", column: "Bar", area: "Area", pie: "Pie", scatter: "Scatter", donut: "Donut", combo: "Columns and a line", waterfall: "Waterfall", histogram: "Histogram", radar: "Radar" };
// The colours of a waterfall: what goes up, what goes down, and a total.
export const WATERFALL = { up: "#1fa67a", down: "#e5484d", total: "#3d6df2" };
// A row of a waterfall that is a total, by its name.
const TOTAL = /^\s*(total|totals|net|end|ending|closing|balance|result|sum|totaal|eind|saldo|gesamt|summe)\b/i;
// The first row of a waterfall named as where it starts (Start, Opening...) is a level too, not a step up.
const START = /^\s*(start|starting|opening|begin|beginning|carried|brought|b\/f|begin(saldo)?|anfang)\b/i;

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Round axis steps: about n steps from lo to hi.
export function niceScale(lo, hi, n = 5) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; }
  lo = Math.max(-1e300, lo); hi = Math.min(1e300, hi);
  // Closer together than numbers this big can be told apart: a scale around them.
  if (hi - lo < Math.max(Math.abs(lo), Math.abs(hi)) * 1e-12) { const by = Math.max(Math.abs(hi) * 1e-9, 1e-300); if (lo !== hi) { lo -= by; hi += by; } }
  if (lo === hi) { if (lo === 0) hi = 1; else if (lo > 0) lo = 0; else hi = 0; }
  const raw = (hi - lo) / n;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw * 0.999) || 10 * p;
  const min = Math.floor(lo / step + 1e-9) * step, max = Math.ceil(hi / step - 1e-9) * step;
  // Counted, never added up until it is past the end: a step can be too small for a big number to grow by.
  const ticks = [], count = Math.min(40, Math.round((max - min) / step) || 0);
  for (let k = 0; k <= count; k++) ticks.push(Number((min + k * step).toPrecision(12)));
  return { min, max, step, ticks };
}

// How a chart writes numbers, months and days in the language of the sheet it is of (d.locale): the marks, thousands, millions
// and billions in short, the months, a day (5 jan, 5. Jan) and what stands after a money sign. A chart without one (or in American English) writes
// 1,234.5, 12K and Jan 5, 2026. The months are the sheet's own (viewer/sheet-format.js; test/chart-language.test.mjs).
const M_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WAYS = {
  "en-GB": { dec: ".", group: ",", big: ["K", "M", "B"], months: M_EN, day: " " },
  "nl-NL": { dec: ",", group: ".", big: ["K", "\u00a0mln", "\u00a0mld"], months: ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"], day: " ", gap: "\u00a0" },
  "de-DE": { dec: ",", group: ".", big: ["\u00a0Tsd.", "\u00a0Mio.", "\u00a0Mrd."], months: ["Jan", "Feb", "Mrz", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"], day: ". " },
  "fr-FR": { dec: ",", group: "\u202f", big: ["\u00a0k", "\u00a0M", "\u00a0Md"], months: ["janv", "f\u00e9vr", "mars", "avr", "mai", "juin", "juil", "ao\u00fbt", "sept", "oct", "nov", "d\u00e9c"], day: " " },
};
let ways = null;      // the ones of the chart that is being drawn
const inWays = (locale, draw) => { const was = ways; ways = Object.hasOwn(WAYS, locale || "") ? WAYS[locale] : null; try { return draw(); } finally { ways = was; } };
const marks = (t) => (ways ? t.replace(/[.,]/g, (c) => (c === "." ? ways.dec : ways.group)) : t);
export const monthName = (locale, m) => (Object.hasOwn(WAYS, locale || "") ? WAYS[locale].months : M_EN)[m];

// A number in few letters. step: the axis' own, so that every one of its labels says its number to the last digit; without one
// (a tip) a number has three figures or more. What is too small for that is 2e-7.
function short(n, step = 0) {
  const big = ways?.big || ["K", "M", "B"], a = Math.abs(n), [k, u] = a >= 1e9 ? [1e9, big[2]] : a >= 1e6 ? [1e6, big[1]] : a >= 1e4 ? [1e3, big[0]] : [1, ""], s = step / k;
  let d = 0;
  if (step) while (d < 12 && Math.abs(Number(s.toFixed(d)) - s) > s * 1e-9) d++;
  if (u) return marks(String(+(n / k).toFixed(Math.max(d, !step && a < 10 * k ? 2 : 1)))) + u;
  if (a && a < 1e-6) return marks(String(+n.toPrecision(step ? 12 : 3)));
  return marks((+n.toPrecision(step ? 12 : 6)).toLocaleString("en-US", { maximumFractionDigits: Math.max(6, d, a && a < 1 ? Math.ceil(-Math.log10(a)) + 2 : 0) }));
}

// A value as the axis and tips show it: short, with the cells' money sign or percent (" €": after the number, as the cells
// have it).
// (Cut in the middle of an emoji: without its half.)
const whole = (s) => s.replace(/[\ud800-\udbff]$/, "");
export const withUnit = (n, unit = "", step = 0) => unit === "%" ? short(n * 100, step * 100) + "%" : unit[0] === " " ? short(n, step) + "\u00a0" + unit.slice(1) : unit ? (n < 0 ? "-" : "") + unit + (ways?.gap || "") + short(Math.abs(n), step) : short(n, step);

// How many decimals a series' values are written with on the chart (values: true): the same on each, as many as the one
// that needs most: 5.0 beside 5.3. Two at most; where all are under 1, what the first two figures of each need. A big
// number is written short (12.3K) and has none of this.
export function decimalsOf(values) {
  const xs = values.filter((v) => v != null && Number.isFinite(v) && v && Math.abs(v) < 1e4), small = xs.every((v) => Math.abs(v) < 1);
  const need = (v) => (/\.(\d+)$/.exec(String(small ? +v.toPrecision(3) : Math.round(v * 100) / 100))?.[1] || "").length;
  return Math.min(4, xs.reduce((n, v) => Math.max(n, need(v)), 0));
}

// ---------- the x of a scatter

// A day is a number, counted as a sheet counts them (1 is 1 January 1900).
const DAY0 = 25569, DAY_MS = 86400000;
// "2026-01-31" as its day; null for anything else. (01/02/2026 is two days, depending on who reads it.)
export function dayOf(s) {
  const t = String(s ?? "").trim(), ms = /^\d{4}-\d\d-\d\d$/.test(t) ? Date.parse(t) : NaN;
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(t) ? ms / DAY_MS + DAY0 : null;
}
const dateAt = (n) => new Date(Math.floor(n - DAY0 + 1e-9) * DAY_MS);
function dayText(n, part = "day") {
  const t = dateAt(n), y = t.getUTCFullYear(), m = (ways?.months || M_EN)[t.getUTCMonth()];
  return part === "year" ? String(y) : part === "month" ? `${m} ${y}` : ways ? `${t.getUTCDate()}${ways.day}${m} ${y}` : `${m} ${t.getUTCDate()}, ${y}`;
}
// Steps of whole days, or from the first of a month or a year to the next one.
function dayScale(lo, hi, n) {
  const raw = Math.max(1, (hi - lo) / n), step = [1, 2, 7, 14].find((s) => s >= raw * 0.999), ticks = [];
  if (step) {
    for (let t = Math.floor(lo); ticks.length < 2 || ticks.at(-1) < hi; t += step) ticks.push(t);
    return { min: ticks[0], max: ticks.at(-1), ticks, text: (t) => dayText(t) };
  }
  const y = raw / 365.25, p = 10 ** Math.max(0, Math.floor(Math.log10(y)));
  const k = [1, 2, 3, 6].find((m) => m * 30.5 >= raw * 0.999) || 12 * [1, 2, 5, 10].map((x) => x * p).find((x) => x >= y * 0.999), from = dateAt(lo);
  for (let m = Math.floor((from.getUTCFullYear() * 12 + from.getUTCMonth()) / k) * k; ticks.length < 2 || ticks.at(-1) < hi; m += k) ticks.push(new Date(0).setUTCFullYear(Math.floor(m / 12), m % 12, 1) / DAY_MS + DAY0);
  return { min: ticks[0], max: ticks.at(-1), ticks, text: (t) => dayText(t, k < 12 ? "month" : "year") };
}
// The axis for these x: {min, max, ticks, text(tick), tip(x)}. days: they are days. Whole numbers that are all years have no
// comma in them and no halves between them.
function xScale(xs, w, days) {
  let lo = Infinity, hi = -Infinity;
  for (const x of xs) if (x != null) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  if (days && lo > -7e5 && hi < 3e6 && lo <= hi) return { ...dayScale(lo, hi, Math.max(2, Math.round(w / 110))), tip: (x) => `${dayText(x)}: `, days: true };
  const n = Math.max(2, Math.round(w / 90));
  if (lo >= 1900 && hi <= 2100 && lo <= hi && xs.every((x) => x == null || Number.isInteger(x))) {
    const step = [1, 2, 5, 10, 20, 50].find((s) => s >= ((hi - lo) / n) * 0.999) || 100, ticks = [];
    for (let t = lo === hi ? lo - step : Math.floor(lo / step) * step; !ticks.length || ticks.at(-1) < hi + (lo === hi ? step : 0); t += step) ticks.push(t);
    return { min: ticks[0], max: ticks.at(-1), ticks, text: String, tip: (x) => `${x}, ` };
  }
  const sc = niceScale(lo, hi, n);
  return { ...sc, text: (t) => short(t, sc.step), tip: (x) => `${short(x)}, ` };
}

// The names along an axis: a long one is cut, in its middle where its start alone is another one's too.
function cutNames(labels) {
  const all = labels.map(String), cut = (l) => (l.length > 14 ? whole(l.slice(0, 13)) + "…" : l), seen = new Map();
  for (const l of all) if (l.length > 14) { const c = cut(l); seen.set(c, (seen.get(c) || new Set()).add(l)); }
  return all.map((l) => (seen.get(cut(l))?.size > 1 && l.length > 14 ? `${whole(l.slice(0, 6))}…${l.slice(-7).replace(/^[\udc00-\udfff]/, "")}` : cut(l)));
}

// The values of each row as shares of it, what they are shares of kept beside them.
function shares(d) {
  const all = d.labels.map((_, i) => d.series.reduce((a, s) => a + (s.line ? 0 : Math.abs(s.values[i] || 0)), 0));
  return { ...d, unit: "%", series: d.series.map((s) => (s.line ? s : { ...s, unit: "%", of: { ...s, unit: s.unit ?? d.unit }, values: s.values.map((v, i) => (v == null || !all[i] ? null : v / all[i])) })) };
}

// Words on a colour: white, or dark where white is too faint to read (4.5 to 1) and dark is clearer.
const DARK = "#0b1224";
const light = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export function inkOn(c) {
  c = /^var\(.*(#[0-9a-f]{6})\)$/i.exec(c)?.[1] || c;
  if (!/^#[0-9a-f]{6}$/i.test(c)) return "#fff";
  const l = light(c), white = 1.05 / (l + 0.05), dark = (l + 0.05) / (light(DARK) + 0.05);
  return white >= 4.5 || white >= dark ? "#fff" : DARK;
}

// About how wide words are in the axis' letters (10.5 px): a CJK letter takes a whole em.
const wordsW = (s) => Array.from(s).reduce((n, ch) => n + (/[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFF60]/.test(ch) ? 10.5 : 5.9), 0);
const SLANT = (35 * Math.PI) / 180;

// The chart as SVG text, w by h. colours: the series' own (a pie's slices'), else ours. chart.stacked: true, or "percent" for
// each part as a share of its bar. d: {labels, series: [{name, values, unit, line?, hidden? (keeps its place in a stack and
// isn't drawn)}], unit, xNumbers?, xDays? (they are days, counted as a sheet counts them)}. chart.quiet: the words about what a
// pie leaves out stand beside it, not in it. chart.dashes: the lines of a line chart differ in their dashes too.
// chart.values: the values stand on the chart itself, for a slide, a page on paper, a phone (no tips there).
// chart.solid: an area chart's areas filled, as PowerPoint draws them (a PowerPoint chart brought in), not tinted.
// A waterfall's steps from the first series: [{from, to, total?} | null], null where there is no number.
export function waterfallSteps(d) {
  const s = d.series[0];
  if (!s) return [];
  let at = 0;
  return s.values.map((v, i) => {
    const total = TOTAL.test(String(d.labels[i] ?? ""));
    if (total) { if (v != null && Math.abs(v - at) > 1e-9 * Math.max(1, Math.abs(at))) at = v; return { from: 0, to: at, total: true }; }
    if (v == null) return null;
    if (i === 0 && START.test(String(d.labels[i] ?? ""))) { at = v; return { from: 0, to: v, total: true }; }
    const from = at;
    at += v;
    return { from, to: at };
  });
}

// A histogram's buckets from the first series' numbers: round edges, about as many as the root of how many numbers there are
// (5 to 20), each bucket from its first edge up to the next (the last takes its top edge too). -> {labels, values, edges,
// step, count} or null when there are no numbers.
export const histogramBins = (d) => inWays(d.locale, () => binsOf(d));
function binsOf(d) {
  const s = d.series[0], xs = (s?.values || []).filter((v) => v != null && Number.isFinite(v));
  if (!xs.length) return null;
  let lo = Infinity, hi = -Infinity;
  for (const x of xs) { if (x < lo) lo = x; if (x > hi) hi = x; }
  const unit = s.unit ?? d.unit, say = (x, step) => withUnit(x, unit, step);
  if (lo === hi) return { labels: [say(lo)], values: [xs.length], edges: [lo, hi], step: 0, count: xs.length };
  const k = Math.max(5, Math.min(20, Math.ceil(Math.sqrt(xs.length)))), raw = (hi - lo) / k, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * p).reduce((a, b) => (Math.abs(Math.log(b / raw)) < Math.abs(Math.log(a / raw)) ? b : a)), start = Math.floor(lo / step + 1e-9) * step;
  let n = Math.max(1, Math.ceil((hi - start) / step - 1e-9));
  if (n > 60) n = 60;
  const edges = Array.from({ length: n + 1 }, (_, i) => Number((start + i * step).toPrecision(12))), values = new Array(n).fill(0);
  for (const x of xs) values[Math.max(0, Math.min(n - 1, Math.floor((x - start) / step + 1e-9)))]++;
  return { labels: values.map((_, i) => `${say(edges[i], step)}–${say(edges[i + 1], step)}`), values, edges, step, count: xs.length };
}

// Where a legend stands besides along the bottom (legend absent or true): as PowerPoint and Excel put it.
export const LEGEND_AROUND = new Set(["right", "left", "top"]);

// A legend that isn't along the bottom: "right" or "left", a column of names beside the plot, which gives up the column's
// width; "top", the names in lines under the title, the plot under them. plot({w, h}) draws the chart without its legend and
// title; names: [[name, i]] (i: the place of its colour); wide(s): how wide s is at 11px; lines(names, w, h): the names in
// lines, [[{i, name, x} | {more, x}]]. Long names are cut; a column that can't hold them all ends in "+3 more".
export function legendAround(pos, names, plot, { w, h, title = "", ink = "#152038", muted = "#5b6886", bg = "transparent", font = "Public Sans, system-ui, sans-serif", colour, wide = (s) => s.length * 6.2, lines = oneRow }) {
  const tH = title ? 22 : 0, LINE = 16, keys = [];
  const cut = (n, room) => { let s = String(n).slice(0, 400); if (wide(s) <= room) return s; while (s.length > 1 && wide(s + "…") > room) s = s.slice(0, -1); return whole(s).trimEnd() + "…"; };
  const key = (it, x, y) => (it.more ? `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="11" fill="${esc(muted)}">+${it.more} more</text>`
    : `<rect x="${x.toFixed(1)}" y="${(y - 8).toFixed(1)}" width="9" height="9" rx="2" fill="${esc(colour(it.i))}"/><text x="${(x + 14).toFixed(1)}" y="${y.toFixed(1)}" font-size="11" fill="${esc(muted)}">${esc(it.name)}</text>`);
  let at, size;
  if (pos === "top") {
    const ls = lines(names, w, h - tH), room = 6 + ls.length * LINE;
    ls.forEach((line, k) => line.forEach((it) => keys.push(key(it, it.x, tH + 18 + k * LINE))));
    at = [0, tH + room]; size = { w, h: Math.max(40, h - tH - room) };
  } else {
    // a column at most a third of the width, as many names as stand in its height, centred beside the plot
    const longest = Math.max(30, Math.min(w / 3, 220) - 26), most = Math.max(1, Math.floor((h - tH - 12) / LINE));
    let items = names.map(([n, i]) => ({ i, name: cut(n, longest) }));
    if (items.length > most) items = [...items.slice(0, most - 1), { more: items.length - most + 1 }];
    const col = Math.ceil(Math.max(...items.map((it) => (it.more ? wide(`+${it.more} more`) : 14 + wide(it.name))))) + 20;
    const x = pos === "left" ? 10 : w - col + 8, y0 = tH + (h - tH - items.length * LINE) / 2 + 12;
    items.forEach((it, k) => keys.push(key(it, x, y0 + k * LINE)));
    at = [pos === "left" ? col : 0, tH]; size = { w: Math.max(60, w - col), h: h - tH };
  }
  const inner = plot(size).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="${esc(font)}">${bg && bg !== "transparent" ? `<rect width="${w}" height="${h}" fill="${esc(bg)}"/>` : ""}`
    + `${title ? `<text x="14" y="22" font-size="13.5" font-weight="600" fill="${esc(ink)}">${esc(title)}</text>` : ""}<g transform="translate(${at[0]} ${at[1]})">${inner}</g>${keys.join("")}</svg>`;
}
// The names in one row, as the bottom legend has them; what doesn't fit is "+3 more".
function oneRow(names, w) {
  const row = [];
  let x = 14;
  for (const [k, [n, i]] of names.entries()) {
    const name = whole(String(n).slice(0, 24)), wide = 14 + name.length * 6.2;
    if (x > 14 && x + wide > w - 10) { row.push({ more: names.length - k, x }); break; }
    row.push({ i, name, x });
    x += wide + 12;
  }
  return [row];
}

export const chartSvg = (chart, d, look) => inWays(d.locale, () => drawn(chart, d, look));
function drawn(chart, d, look) {
  let { w, h, colours = null, ink = "#152038", muted = "#5b6886", line = "#dbe4f3", bg = "transparent", font = "Public Sans, system-ui, sans-serif" } = look;
  // What goes into the SVG as it is (the page puts it in with innerHTML) is a number or escaped.
  w = Number(w) > 0 ? Number(w) : 400; h = Number(h) > 0 ? Number(h) : 240;
  const round0 = chart.type === "pie" || chart.type === "donut";
  // a legend beside the plot or above it: the plot drawn without it, in the room left (a scatter's x is no series)
  if (LEGEND_AROUND.has(chart.legend) && !["waterfall", "histogram"].includes(chart.type) && (d.series.length > 1 || (round0 && d.series.length))) {
    return legendAround(chart.legend, (round0 ? d.labels : d.series.map((s) => s.name)).map((n, i) => [n, i]).slice(chart.type === "scatter" && d.xNumbers ? 1 : 0), (s) => drawn({ ...chart, legend: false, title: "" }, d, { ...look, ...s }),
      { w, h, title: chart.title ?? "", ink, muted, bg, font, colour: (i) => colours?.[i % colours.length] || PALETTE[i % PALETTE.length] });
  }
  [ink, muted, line, bg] = [ink, muted, line, bg].map(esc);
  const type = chart.type || "bar", round = type === "pie" || type === "donut";
  // A histogram: the first series counted into buckets, drawn as bars that touch.
  if (type === "histogram" && d.series.length) {
    const b = binsOf(d), s = d.series[0];
    d = { ...d, labels: b ? b.labels : [], unit: "", series: b ? [{ name: s.name, values: b.values, unit: "" }] : [], empty: d.empty || "No numbers to count" };
  }
  const piled = type === "area" && !!chart.stacked, stacked = type === "stacked" || (!!chart.stacked && !["line", "area", "pie", "donut", "scatter", "waterfall", "histogram", "radar"].includes(type));
  if (chart.stacked === "percent" && (stacked || piled)) d = shares(d);
  // a tip: in its own series' unit, and for a share the value it is of
  const sv = (s, n) => withUnit(n, s?.unit ?? d.unit);
  // a value as it is written on the chart itself
  const two = (v) => Math.round(v * 100) / 100;
  const says = (s, v) => {
    const unit = s.unit ?? d.unit, a = Math.abs(v), minus = v < 0 ? "-" : "", to = (x, n) => marks(x.toLocaleString("en-US", { minimumFractionDigits: n, maximumFractionDigits: n }));
    if (s.of) return `${Math.round(v * 100)}%`;
    if (unit === "%") return s.values.some((x) => x != null && Math.round(x * 1000) % 10) && a < 100 ? `${to(v * 100, 1)}%` : withUnit(Math.round(v * 1000) / 1000, "%");
    if (unit && cents(s) && a < 1e4) return unit[0] === " " ? `${minus}${to(a, 2)}\u00a0${unit.slice(1)}` : `${minus}${unit}${ways?.gap || ""}${to(a, 2)}`;
    const n = unit ? 0 : decimalsOf(s.values);
    return n && a < 1e4 && (!v || +v.toFixed(n)) ? to(v, n) : sv(s, a >= 1 ? two(v) : v);
  };
  // Money with cents in it has them on every value: €5.90, €6.00.
  const cents = (s) => !!(s.unit ?? d.unit) && s.values.some((v) => v != null && Math.abs(v) < 1e4 && Math.abs(v * 100 - Math.round(v) * 100) >= 1);
  const said = (s, i) => (s.of ? `${sv(s.of, s.of.values[i])} (${marks(String(Math.round(s.values[i] * 1000) / 10))}%)` : sv(s, s.values[i]));
  const legend = chart.legend !== false && type !== "waterfall" && type !== "histogram" && (d.series.length > 1 || round);
  const title = chart.title ?? "";
  const top = title ? 34 : 12;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="${esc(font)}">`];
  if (bg !== "transparent") out.push(`<rect width="${w}" height="${h}" fill="${bg}"/>`);
  if (title) out.push(`<text x="14" y="22" font-size="13.5" font-weight="600" fill="${ink}">${esc(title)}</text>`);
  if (!d.series.length) {
    out.push(`<text x="${w / 2}" y="${h / 2}" text-anchor="middle" font-size="12.5" fill="${muted}">${esc(d.empty || "No numbers yet")}</text></svg>`);
    return out.join("");
  }
  const legH = legend ? 24 : 0;
  const color = (i) => esc(colours?.[i % colours.length] || PALETTE[i % PALETTE.length]);
  // the legend: one row along the bottom
  if (legend) {
    const names = round ? d.labels : d.series.map((s) => s.name);
    let x = 14;
    const y = h - 12;
    names.forEach((n, i) => {
      const t = whole(String(n).slice(0, 24));
      if (x > w - 40) return;
      out.push(`<rect x="${x}" y="${y - 8}" width="9" height="9" rx="2" fill="${color(i)}"/><text x="${x + 14}" y="${y}" font-size="11" fill="${muted}">${esc(t)}</text>`);
      x += 24 + t.length * 6.2;
    });
  }
  if (round) {
    const s = d.series[0];
    const vals = s.values.map((v) => (v != null && v > 0 ? v : 0));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    // what is below zero is no slice: it is named
    const low = chart.quiet ? [] : s.values.map((v, i) => [v, i]).filter(([v]) => v < 0), room = h - top - legH - (low.length ? 16 : 0);
    const cx = w / 2, cy = top + room / 2, rr = Math.max(10, Math.min(w, room) / 2 - 10);
    if (low.length) {
      const words = `Not in the picture: ${low.map(([v, i]) => `${d.labels[i]}, ${sv(s, v)}`).join("; ")}`, fits = Math.floor((w - 20) / 5.9);
      out.push(`<text x="${cx}" y="${h - legH - 5}" text-anchor="middle" font-size="10.5" fill="${muted}">${esc(words.length > fits ? whole(words.slice(0, fits - 1)) + "…" : words)}</text>`);
    }
    let a0 = -Math.PI / 2;
    // A donut: the slices are a ring, its total in the middle.
    const hole = type === "donut" ? rr * 0.58 : 0, cut = bg === "transparent" ? "#fff" : bg;
    vals.forEach((v, i) => {
      if (!v) return;
      const a1 = a0 + (v / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a, r = rr) => `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
      const tip = `<title>${esc(d.labels[i])}: ${esc(sv(s, v))}</title>`;
      // (A slice that all but fills the pie starts and ends on one point: a circle.)
      const whole = v === total || (large && p(a0) === p(a1));
      if (hole) out.push(whole ? `<circle cx="${cx}" cy="${cy}" r="${((rr + hole) / 2).toFixed(2)}" fill="none" stroke="${color(i)}" stroke-width="${(rr - hole).toFixed(2)}">${tip}</circle>`
        : `<path d="M${p(a0)} A${rr},${rr} 0 ${large} 1 ${p(a1)} L${p(a1, hole)} A${hole},${hole} 0 ${large} 0 ${p(a0, hole)} Z" fill="${color(i)}" stroke="${cut}" stroke-width="1.5">${tip}</path>`);
      else out.push(v === total ? `<circle cx="${cx}" cy="${cy}" r="${rr}" fill="${color(i)}"/>` : whole ? `<circle cx="${cx}" cy="${cy}" r="${rr}" fill="${color(i)}">${tip}</circle>` : `<path d="M${cx},${cy} L${p(a0)} A${rr},${rr} 0 ${large} 1 ${p(a1)} Z" fill="${color(i)}" stroke="${cut}" stroke-width="1.5">${tip}</path>`);
      const mid = (a0 + a1) / 2, at = hole ? (rr + hole) / 2 : rr * 0.62;
      const big = chart.values && v / total > 0.09 && rr > 50, tx = (cx + at * Math.cos(mid)).toFixed(1), ty = cy + at * Math.sin(mid) + 4;
      if (v / total > 0.06) out.push(`<text x="${tx}" y="${(big ? ty - 6 : ty).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="${inkOn(color(i))}">${big ? `${esc(says(s, v))}<tspan x="${tx}" dy="12.5" font-weight="400" font-size="10">` : ""}${Math.round((v / total) * 100)}%${big ? "</tspan>" : ""}</text>`);
      a0 = a1;
    });
    if (hole && hole > 22) {
      const sum = vals.reduce((a, b) => a + b, 0), t = sv(s, sum), big = Math.max(11, Math.min(22, hole * 0.42, (hole * 1.7) / Math.max(3, t.length) * 1.6));
      out.push(`<text x="${cx}" y="${(cy + big * 0.35).toFixed(1)}" text-anchor="middle" font-size="${big.toFixed(1)}" font-weight="650" fill="${ink}">${esc(t)}</text>`);
      if (hole > 40) out.push(`<text x="${cx}" y="${(cy + big * 0.35 + 15).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="${muted}">${esc(whole(String(s.name || "Total").slice(0, 22)))}</text>`);
    }
    out.push("</svg>");
    return out.join("");
  }

  if (type === "radar") { radar(out, d, { w, h, top, legH, color, ink, muted, line, sv }); out.push("</svg>"); return out.join(""); }
  const horizontal = type === "column";
  const n = d.labels.length;
  // A waterfall: the first series, each value a step from where the one before ended, a row named as a total (Total, Net,
  // End...) standing on zero with the sum so far (its own number, when it has one, is what it shows).
  const steps = type === "waterfall" ? waterfallSteps(d) : null;
  // the value range
  let lo = 0, hi = 0;
  if (type === "scatter") {
    lo = Infinity; hi = -Infinity;
    for (const s of d.series.slice(d.xNumbers ? 1 : 0)) for (const v of s.values) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (lo > 0 && lo < hi / 3) lo = 0;
  } else if (piled) {
    // each on the one before it: the axis holds every sum on the way
    for (let i = 0; i < n; i++) { let p = 0; for (const s of d.series) { p += s.values[i] || 0; lo = Math.min(lo, p); hi = Math.max(hi, p); } }
  } else if (stacked) {
    for (const s of d.series) if (s.line) for (const v of s.values) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let i = 0; i < n; i++) { let p = 0, q = 0; for (const s of d.series) { if (s.line) continue; const v = s.values[i] || 0; if (v >= 0) p += v; else q += v; } hi = Math.max(hi, p); lo = Math.min(lo, q); }
  } else if (steps) for (const st of steps) { if (!st) continue; lo = Math.min(lo, st.from, st.to); hi = Math.max(hi, st.from, st.to); }
  else for (const s of d.series) for (const v of s.values) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  let marksOn = Math.max(2, Math.round((horizontal ? w : h) / 70)), sc = niceScale(lo, hi, marksOn);
  if (type === "histogram") while (marksOn > 1 && !Number.isInteger(sc.step)) sc = niceScale(lo, hi, --marksOn);      // how many: no halves
  const num = (t) => withUnit(t, d.unit, sc.step);
  const labW = horizontal ? Math.min(110, 12 + d.labels.reduce((n, l) => Math.max(n, String(l).length), 0) * 6.2) : Math.max(28, 12 + Math.max(...sc.ticks.map((t) => num(t).length)) * 6.4);
  // The names along the bottom stand straight when each has room; up to 16 of them are set at a slant when that gives them
  // room. (More of them, or a chart too low for it: some are left out.)
  const names = cutNames(d.labels);
  const widest = names.reduce((x, t) => Math.max(x, wordsW(t)), 0), room = (w - 26 - labW) / Math.max(1, n);
  const slant = !horizontal && type !== "scatter" && n <= 16 && widest + 5 > room && room >= 14 && h >= 180;
  const L = Math.max(10 + labW, slant ? wordsW(names[0]) * Math.cos(SLANT) + 8 - room / 2 : 0), R = w - 16, T = top + 6, B = h - legH - (horizontal ? 22 : slant ? 16 + Math.ceil(widest * Math.sin(SLANT)) : 24);
  if (R - L < 20 || B - T < 20) { out.push("</svg>"); return out.join(""); }
  const valPos = horizontal ? (v) => L + ((v - sc.min) / (sc.max - sc.min)) * (R - L) : (v) => B - ((v - sc.min) / (sc.max - sc.min)) * (B - T);
  // grid lines and value labels
  for (const t of sc.ticks) {
    const p = valPos(t).toFixed(1);
    if (horizontal) out.push(`<line x1="${p}" y1="${T}" x2="${p}" y2="${B}" stroke="${line}"/><text x="${p}" y="${B + 15}" text-anchor="middle" font-size="10.5" fill="${muted}">${esc(num(t))}</text>`);
    else out.push(`<line x1="${L}" y1="${p}" x2="${R}" y2="${p}" stroke="${line}"/><text x="${L - 6}" y="${(+p + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${muted}">${esc(num(t))}</text>`);
  }
  if (type === "scatter") {
    // (Labels that are dates, half of them or more, are x too.)
    const dates = d.xNumbers ? null : d.labels.map(dayOf), days = d.xNumbers ? !!d.xDays : dates.filter((x) => x != null).length * 2 >= n;
    const xs = d.xNumbers || (days ? dates : d.labels.map((_, i) => i + 1)), ax = xScale(xs, w, days);
    const xp = (x) => L + ((x - ax.min) / (ax.max - ax.min)) * (R - L);
    for (const t of ax.ticks) {
      const at = xp(t), half = ax.days ? wordsW(ax.text(t)) / 2 + 2 : -w;
      out.push(`<text x="${Math.max(half, Math.min(w - half, at)).toFixed(1)}" y="${B + 15}" text-anchor="middle" font-size="10.5" fill="${muted}">${esc(ax.text(t))}</text>`);
    }
    d.series.slice(d.xNumbers ? 1 : 0).forEach((s, si) => {
      s.values.forEach((v, i) => { if (v == null || xs[i] == null) return; out.push(`<circle cx="${xp(xs[i]).toFixed(1)}" cy="${valPos(v).toFixed(1)}" r="3.6" fill="${color(si + (d.xNumbers ? 1 : 0))}" fill-opacity="0.85"><title>${esc(ax.tip(xs[i]))}${esc(sv(s, v))}</title></circle>`); });
    });
    out.push(`<line x1="${L}" y1="${B}" x2="${R}" y2="${B}" stroke="${muted}" stroke-opacity="0.5"/></svg>`);
    return out.join("");
  }
  // chart.values: each value written on the chart, over its bar or point, in its part of a stack where it fits. One that
  // would lie on another, or over the edge, is left out (its tip still has it).
  const labels = [], taken = [];
  const label = (t, x, y, { anchor = "middle", fill = ink, within = 0 } = {}) => {
    const tw = wordsW(t) + 2, x1 = anchor === "middle" ? x - tw / 2 : anchor === "end" ? x - tw : x;
    if ((within && tw > within) || x1 < 1 || x1 + tw > w - 1 || y < 9 || y > h - legH - 2) return false;
    if (taken.some((b) => x1 < b.x + b.w + 1 && b.x < x1 + tw + 1 && y - 9 < b.y + b.h && b.y < y + 2)) return false;
    taken.push({ x: x1, y: y - 9, w: tw, h: 11 });
    labels.push(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" font-size="10.5" font-weight="600" fill="${fill}">${esc(t)}</text>`);
    return true;
  };
  // categories
  const band = (horizontal ? B - T : R - L) / Math.max(1, n);
  const catPos = (i) => (horizontal ? T : L) + band * (i + 0.5);
  // Where there is no room for all: one in so many, and always the first and the last.
  const need = horizontal ? 13 : slant ? 14 : widest + 5, every = Math.max(1, Math.ceil(need / band));
  names.forEach((t, i) => {
    if (i !== n - 1 && (i % every || (i && (n - 1 - i) * band < need))) return;
    if (horizontal) out.push(`<text x="${L - 6}" y="${(catPos(i) + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${muted}">${esc(t)}</text>`);
    else if (slant) out.push(`<text x="${(catPos(i) + 4).toFixed(1)}" y="${B + 12}" text-anchor="end" transform="rotate(-35 ${(catPos(i) + 4).toFixed(1)} ${B + 12})" font-size="10.5" fill="${muted}">${esc(t)}</text>`);
    else {
      // (Its middle moves in a little where half of it would go over the edge.)
      const half = wordsW(t) / 2, x = Math.max(half + 2, Math.min(w - half - 2, catPos(i)));
      out.push(`<text x="${x.toFixed(1)}" y="${B + 15}" text-anchor="middle" font-size="10.5" fill="${muted}">${esc(t)}</text>`);
    }
  });
  const zero = valPos(Math.max(sc.min, Math.min(sc.max, 0)));
  const base = new Array(n).fill(0), any = (i) => d.series.some((s) => s.values[i] != null);
  const lines = (which) => {
    d.series.forEach((s, si) => {
      if (!which(s)) return;
      // (In a pile a missing value adds nothing; where all are missing there is a gap.)
      const under = [...base], tops = piled ? s.values.map((v, i) => (any(i) ? (base[i] += v || 0) : null)) : s.values;
      if (s.hidden) return;
      const dash = chart.dashes && type === "line" ? DASHES[si % DASHES.length] : "";
      const pts = tops.map((v, i) => (v == null ? null : [catPos(i), valPos(v), i]));
      const segs = [];
      let cur = [];
      for (const p of pts) { if (p) cur.push(p); else if (cur.length) { segs.push(cur); cur = []; } }
      if (cur.length) segs.push(cur);
      const at = ([x, y], k) => `${k ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
      for (const seg of segs) {
        const dd = seg.map(at).join(" ");
        if (type === "area") out.push(`<path d="${dd} ${(piled ? seg.map(([x, , i]) => [x, valPos(under[i])]).reverse() : [[seg.at(-1)[0], zero], [seg[0][0], zero]]).map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} Z" fill="${color(si)}" fill-opacity="${chart.solid ? 1 : 0.18}"/>`);
        out.push(`<path d="${dd}" fill="none" stroke="${color(si)}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="${dash ? "butt" : "round"}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`);
      }
      // A dot on every value, or, of many, on those that stand alone: no line shows them.
      if (chart.values && n <= 40) for (const seg of segs) seg.forEach(([x, y, i], k) => {
        if (s.values[i] == null) return;
        // (in a dip under its point, where the line isn't)
        const dip = seg[k - 1] && seg[k + 1] && seg[k - 1][1] < y - 6 && seg[k + 1][1] < y - 6, t = says(s, s.values[i]);
        label(t, x, dip ? y + 16 : y - 7) || label(t, x, dip ? y - 7 : y + 16);
      });
      for (const p of n <= 40 ? segs.flat() : segs.filter((seg) => seg.length === 1).flat()) if (s.values[p[2]] != null) out.push(`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.8" fill="${color(si)}"><title>${esc(s.name)} · ${esc(d.labels[p[2]])}: ${esc(said(s, p[2]))}</title></circle>`);
    });
  };
  if (type === "line" || type === "area") lines(() => true);
  else if (steps) {
    const s = d.series[0], inner = band * 0.62;
    let last = null;
    steps.forEach((st, i) => {
      if (!st) return;
      const p1 = valPos(st.from), p2 = valPos(st.to), x = catPos(i) - inner / 2;
      const fill = esc(st.total ? WATERFALL.total : st.to >= st.from ? WATERFALL.up : WATERFALL.down);
      const tip = `<title>${esc(d.labels[i])}: ${st.total ? esc(sv(s, st.to)) : `${st.to >= st.from ? "+" : "-"}${esc(sv(s, Math.abs(st.to - st.from)))}, to ${esc(sv(s, st.to))}`}</title>`;
      // a thin line from the end of the step before
      if (last != null) out.push(`<line x1="${(last.x + inner).toFixed(1)}" y1="${valPos(last.to).toFixed(1)}" x2="${x.toFixed(1)}" y2="${valPos(last.to).toFixed(1)}" stroke="${muted}" stroke-opacity="0.55" stroke-dasharray="2 2"/>`);
      out.push(`<rect x="${x.toFixed(1)}" y="${Math.min(p1, p2).toFixed(1)}" width="${Math.max(1, inner).toFixed(1)}" height="${Math.max(1, Math.abs(p2 - p1)).toFixed(1)}" rx="2" fill="${fill}">${tip}</rect>`);
      if (chart.values) label(st.total ? says(s, st.to) : `${st.to >= st.from ? "+" : "-"}${says(s, Math.abs(st.to - st.from))}`, catPos(i), Math.min(p1, p2) - 4);
      last = { x, to: st.to };
    });
  } else {
    // bars and a line: the last series is the line, over the bars
    const combo = type === "combo" && d.series.length > 1 ? d.series.at(-1) : null;
    const over = (s) => (!!s.line || s === combo) && !horizontal, bars = d.series.filter((s) => !over(s));
    const k = stacked ? 1 : Math.max(1, bars.length);
    // (a few bars aren't each a third of the chart wide: at most a fifth of it, a group side by side a third, as Excel's)
    const inner = type === "histogram" ? band : Math.min(band * 0.72, (horizontal ? B - T : R - L) * (k > 1 ? 0.34 : 0.2)), bw = inner / k;
    const pos = new Array(n).fill(0), neg = new Array(n).fill(0);
    // More bars than pixels (thousands of rows): one bar per pixel, from the lowest to the highest value it stands for,
    // with the rows it covers in its tip. It looks the same and draws in a moment instead of a sixth of a second.
    const thin = !stacked && band * 0.72 / k < 1;
    d.series.forEach((s, si) => {
      if (over(s)) return;
      const at = bars.indexOf(s);
      if (thin) {
        if (s.hidden) return;
        const slots = new Map();
        s.values.forEach((v, i) => {
          if (v == null) return;
          const key = Math.floor(catPos(i)), x = slots.get(key);
          if (!x) slots.set(key, { lo: Math.min(0, v), hi: Math.max(0, v), i1: i, i2: i, min: i, max: i });
          else { x.lo = Math.min(x.lo, v); x.hi = Math.max(x.hi, v); x.i2 = i; if (v < s.values[x.min]) x.min = i; if (v > s.values[x.max]) x.max = i; }
        });
        const size = Math.max(1, Math.min(2, band * slots.size / Math.max(1, n)));
        for (const [px, x] of slots) {
          const p1 = valPos(x.lo), p2 = valPos(x.hi), off = px + (stacked ? 0 : at * size / k);
          const tip = `<title>${esc(s.name)} · ${esc(d.labels[x.i1])}${x.i2 > x.i1 ? ` to ${esc(d.labels[x.i2])}` : ""}: ${x.min === x.max ? esc(said(s, x.min)) : `${esc(said(s, x.min))} to ${esc(said(s, x.max))}`}</title>`;
          if (horizontal) out.push(`<rect x="${Math.min(p1, p2).toFixed(1)}" y="${off}" width="${Math.abs(p2 - p1).toFixed(1)}" height="${size}" fill="${color(si)}">${tip}</rect>`);
          else out.push(`<rect x="${off}" y="${Math.min(p1, p2).toFixed(1)}" width="${size}" height="${Math.abs(p2 - p1).toFixed(1)}" fill="${color(si)}">${tip}</rect>`);
        }
        return;
      }
      s.values.forEach((v, i) => {
        if (v == null) return;
        let a, b2;
        if (stacked) { if (v >= 0) { a = pos[i]; pos[i] += v; b2 = pos[i]; } else { a = neg[i]; neg[i] += v; b2 = neg[i]; } }
        else { a = 0; b2 = v; }
        if (s.hidden) return;
        const p1 = valPos(a), p2 = valPos(b2);
        const off = catPos(i) - inner / 2 + (stacked ? 0 : at * bw);
        const tip = `<title>${esc(s.name)} · ${esc(d.labels[i])}: ${esc(said(s, i))}</title>`;
        if (horizontal) out.push(`<rect x="${Math.min(p1, p2).toFixed(1)}" y="${off.toFixed(1)}" width="${Math.abs(p2 - p1).toFixed(1)}" height="${Math.max(1, bw - 1.5).toFixed(1)}" rx="2" fill="${color(si)}">${tip}</rect>`);
        else out.push(`<rect x="${off.toFixed(1)}" y="${Math.min(p1, p2).toFixed(1)}" width="${Math.max(1, bw - 1.5).toFixed(1)}" height="${Math.abs(p2 - p1).toFixed(1)}" rx="2" fill="${color(si)}">${tip}</rect>`);
        if (!chart.values) return;
        const t = says(s, v), mid = off + Math.max(1, bw - 1.5) / 2, len = Math.abs(p2 - p1), on = inkOn(color(si));
        if (stacked) { if (v && (horizontal ? len > wordsW(t) + 6 && bw > 12 : len > 13)) label(t, horizontal ? (p1 + p2) / 2 : mid, horizontal ? mid + 3.7 : (p1 + p2) / 2 + 3.7, { fill: on, within: horizontal ? 0 : bw + 2 }); }
        else if (!horizontal) label(t, mid, v < 0 ? p2 + 12 : p2 - 4);
        else if (bw > 9) (v < 0 ? p2 - 5 - wordsW(t) > L && label(t, p2 - 4, mid + 3.7, { anchor: "end" }) : label(t, p2 + 4, mid + 3.7, { anchor: "start" })) || (len > wordsW(t) + 10 && label(t, v < 0 ? p2 + 5 : p2 - 5, mid + 3.7, { anchor: v < 0 ? "start" : "end", fill: on }));
      });
    });
    lines(over);
  }
  if (horizontal) out.push(`<line x1="${zero.toFixed(1)}" y1="${T}" x2="${zero.toFixed(1)}" y2="${B}" stroke="${muted}" stroke-opacity="0.5"/>`);
  else out.push(`<line x1="${L}" y1="${zero.toFixed(1)}" x2="${R}" y2="${zero.toFixed(1)}" stroke="${muted}" stroke-opacity="0.5"/>`);
  out.push(...labels, "</svg>");
  return out.join("");
}

// A radar: a spoke for each label, round from the top, each series a shape through its values, rings at round numbers.
function radar(out, d, { w, h, top, legH, color, ink, muted, line, sv }) {
  const n = d.labels.length, room = h - top - legH, names = cutNames(d.labels);
  const longest = names.reduce((x, t) => Math.max(x, wordsW(t)), 0);
  const rr = Math.max(10, Math.min((w - 2 * Math.min(110, longest + 12)) / 2, (room - 36) / 2)), cx = w / 2, cy = top + room / 2;
  let lo = 0, hi = 0;
  for (const s of d.series) for (const v of s.values) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const sc = niceScale(lo, hi, 4), r = (v) => ((v - sc.min) / (sc.max - sc.min || 1)) * rr;
  const ang = (i) => -Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2, at = (i, rad) => [cx + rad * Math.cos(ang(i)), cy + rad * Math.sin(ang(i))];
  const poly = (pts) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  // rings, and their numbers up the first spoke
  for (const t of sc.ticks) {
    if (t === sc.min) continue;
    out.push(n >= 3 ? `<polygon points="${poly(d.labels.map((_, i) => at(i, r(t))))}" fill="none" stroke="${line}"/>` : `<circle cx="${cx}" cy="${cy}" r="${r(t).toFixed(1)}" fill="none" stroke="${line}"/>`);
    out.push(`<text x="${(cx + 4).toFixed(1)}" y="${(cy - r(t) + 11).toFixed(1)}" font-size="10" fill="${muted}">${esc(withUnit(t, d.unit, sc.step))}</text>`);
  }
  // spokes and their names
  names.forEach((t, i) => {
    const [x, y] = at(i, rr), [lx, ly] = at(i, rr + 8), c = Math.cos(ang(i));
    out.push(`<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${line}"/>`);
    out.push(`<text x="${lx.toFixed(1)}" y="${(ly + 3.5 + Math.sin(ang(i)) * 5).toFixed(1)}" text-anchor="${c > 0.25 ? "start" : c < -0.25 ? "end" : "middle"}" font-size="10.5" fill="${muted}">${esc(t)}</text>`);
  });
  // each series: missing values sit at the middle
  d.series.forEach((s, si) => {
    if (s.hidden) return;
    const pts = s.values.map((v, i) => at(i, v == null ? 0 : r(Math.max(sc.min, v))));
    out.push(`<polygon points="${poly(pts)}" fill="${color(si)}" fill-opacity="0.14" stroke="${color(si)}" stroke-width="2" stroke-linejoin="round"/>`);
    pts.forEach(([x, y], i) => { if (s.values[i] != null) out.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.8" fill="${color(si)}"><title>${esc(s.name)} · ${esc(d.labels[i])}: ${esc(sv(s, s.values[i]))}</title></circle>`); });
  });
  if (!n) out.push(`<text x="${cx}" y="${cy}" text-anchor="middle" font-size="12.5" fill="${ink}">No labels</text>`);
}
