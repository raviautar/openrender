// OpenRender: a chart in a PowerPoint file as one of ours (viewer/sheet-chart.js), from the numbers the file keeps with it.
// Used by lib/pptx-read.mjs. No dependencies.
//
//   chartOf(xml tree) -> {kind (their name for it), chart: {type, title?, legend?, stacked?}, data: {labels, series: [{name,
//                        values, unit}], unit, xNumbers}, colours: [..], size, notes: [what is drawn otherwise]} | {kind, why}
//   chartPicture(c, {w, h, ...}) -> the <svg>, in the series' own colours
//
// The numbers stay on the element (data-oa-chart), so an agent can read them and draw the chart again.

import { kid, kids, within } from "./xml-read.mjs";
import { chartSvg, PALETTE } from "../viewer/sheet-chart.js";
import { num, clamp, colourIn, fillNode, css, on } from "./pptx-look.mjs";

const TYPES = { "c:barChart": "bar", "c:bar3DChart": "bar", "c:lineChart": "line", "c:line3DChart": "line", "c:areaChart": "area", "c:area3DChart": "area", "c:pieChart": "pie", "c:pie3DChart": "pie", "c:doughnutChart": "pie", "c:ofPieChart": "pie", "c:scatterChart": "scatter", "c:bubbleChart": "scatter" };
const NAMES = { "c:radarChart": "radar", "c:stockChart": "stock", "c:surfaceChart": "surface", "c:surface3DChart": "surface", "c:bubbleChart": "bubble", "c:doughnutChart": "doughnut", "c:ofPieChart": "pie of pie" };
const MAX_POINTS = 2000, MAX_SERIES = 40;

// The points kept with a series' reference, by place: [value | null]. text: as words.
function points(ref, text) {
  const c = ref && (kid(ref, "c:numRef", "c:numCache") || kid(ref, "c:strRef", "c:strCache") || kid(ref, "c:numLit") || kid(ref, "c:strLit") || kid(ref, "c:multiLvlStrRef", "c:multiLvlStrCache"));
  if (!c) return null;
  const fmt = (kid(c, "c:formatCode")?.t || "").slice(0, 200);
  const from = c.n === "c:multiLvlStrCache" ? kid(c, "c:lvl") : c;
  const pts = kids(from, "c:pt"), n = clamp(Math.round(num(kid(c, "c:ptCount")?.a.val, pts.length)), 0, MAX_POINTS);
  const out = new Array(n).fill(null);
  for (const p of pts) {
    const i = num(p.a.idx, -1), v = (kid(p, "c:v")?.t ?? "").slice(0, 200);
    if (!Number.isInteger(i) || i < 0 || i >= n) continue;
    out[i] = text ? (kid(c, "c:formatCode") && isDate(fmt) ? dateOf(v, fmt) : shortNumber(v)) : v.trim() === "" || !Number.isFinite(Number(v)) ? null : clamp(Number(v), -1e100, 1e100);
  }
  return { list: out, fmt };
}
const shortNumber = (v) => (/^-?\d+\.\d{6,}$/.test(v) ? String(Number(Number(v).toPrecision(8))) : v);
// Numbers so close together that a step between them is no step at all (an axis could never be drawn): one number.
function settle(list) {
  let lo = Infinity, hi = -Infinity;
  for (const v of list.flat()) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return hi > lo && hi - lo < 1e-12 * Math.max(Math.abs(lo), Math.abs(hi)) ? list.map((vs) => vs.map((v) => (v == null ? v : lo))) : list;
}
const isDate = (f) => /[ymd]/i.test(f.replace(/"[^"]*"|\[[^\]]*\]/g, "")) && !/[#0]/.test(f.replace(/"[^"]*"/g, ""));
function dateOf(v, fmt) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 1 || n > 2958465) return v;
  const d = new Date(Math.round((n - 25569) * 86400000)), M = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return !/d/i.test(fmt) ? (/m/i.test(fmt) ? `${M} ${d.getUTCFullYear()}` : String(d.getUTCFullYear())) : `${M} ${d.getUTCDate()}${/y/i.test(fmt) ? `, ${d.getUTCFullYear()}` : ""}`;
}
const unitOf = (fmt) => (/%/.test(fmt) ? "%" : (/[$€£¥]/.exec(fmt) || [""])[0]);
const wordsOf = (tx) => within(tx, "a:t").map((t) => t.t).join("").trim() || (kid(tx, "c:strRef") ? points(tx, true)?.list[0] : kid(tx, "c:v")?.t) || "";

export function chartOf(root, look) {
  const chart = kid(root, "c:chart"), plot = kid(chart, "c:plotArea"), notes = [];
  const all = (plot?.c || []).filter((k) => /Chart$/.test(k.n));
  if (!all.length) return { kind: "chart", why: "it has nothing drawn in it" };
  const main = all.find((k) => TYPES[k.n]) || all[0], name = NAMES[main.n] || TYPES[main.n] || "chart";
  const title = kid(chart, "c:title") ? wordsOf(kid(chart, "c:title", "c:tx")) : "";
  if (!TYPES[main.n]) return { kind: name, title, why: `OpenRender has no ${name} chart`, table: tableOf(main) };
  const type = TYPES[main.n], sers = [];
  for (const g of all) if (TYPES[g.n] && (TYPES[g.n] === "pie" ? g === main : type !== "pie" && type !== "scatter" ? TYPES[g.n] !== "scatter" : TYPES[g.n] === type)) for (const s of kids(g, "c:ser")) if (sers.length < MAX_SERIES) sers.push(s);
  if (all.some((g) => g !== main && (TYPES[g.n] || g.n) !== type)) notes.push(`it mixes kinds, and all of it is drawn as ${type === "bar" ? "bars" : `a ${type} chart`}`);
  if (/3D/.test(main.n)) notes.push("it is drawn flat, not in 3D");
  if (NAMES[main.n]) notes.push(main.n === "c:bubbleChart" ? "its bubbles are dots of one size" : `it is drawn as a pie`);
  sers.sort((a, b) => num(kid(a, "c:order")?.a.val) - num(kid(b, "c:order")?.a.val));

  const cats = sers.map((s) => points(kid(s, "c:cat"), true)).find(Boolean);
  let series = sers.map((s, i) => {
    const v = points(kid(s, "c:val") || kid(s, "c:yVal"), false);
    if (!v) return null;
    const pr = kid(s, "c:spPr"), f = fillNode(pr), l = fillNode(kid(pr, "a:ln"));
    const seen = (type === "line" ? l : type === "scatter" ? fillNode(kid(s, "c:marker", "c:spPr")) || l : f) || f || l;
    const c = seen?.n === "a:solidFill" ? colourIn(seen, look) : seen?.n === "a:gradFill" ? colourIn(kid(seen, "a:gsLst")?.c[0], look) : null;
    return { name: String(wordsOf(kid(s, "c:tx")) || `Series ${i + 1}`).slice(0, 200), values: v.list, unit: unitOf(kid(s, "c:dLbls", "c:numFmt")?.a.formatCode || v.fmt), x: type === "scatter" ? points(kid(s, "c:xVal"), false)?.list : null, colour: c ? css({ ...c, a: 1 }) : null, ser: s };
  }).filter((s) => s && s.values.some((v) => v != null));
  if (!series.length) return { kind: name, title, why: "its numbers aren't in the file" };
  const accent = (i) => css({ ...(look.scheme.get(`accent${(i % 6) + 1}`) || { r: 61, g: 109, b: 242 }), a: 1 });
  let colours = series.map((s, i) => s.colour || accent(i)), xNumbers = null;

  const n = Math.max(cats?.list.length || 0, ...series.map((s) => s.values.length));
  let labels = Array.from({ length: n }, (_, i) => cats?.list[i] ?? (cats ? "" : String(i + 1)));
  if (type === "pie") {
    if (series.length > 1) notes.push("only its first ring is drawn");
    series = series.slice(0, 1);
    const own = new Map(kids(series[0].ser, "c:dPt").map((d) => { const f = fillNode(kid(d, "c:spPr")), c = f?.n === "a:solidFill" ? colourIn(f, look) : null; return [num(kid(d, "c:idx")?.a.val), c ? css({ ...c, a: 1 }) : null]; }));
    colours = labels.map((_, i) => own.get(i) || accent(i));
  }
  if (type === "scatter") {
    // one column of x for all, as ours has it: where each has its own, they share one list with gaps
    const same = series.every((s) => String(s.x) === String(series[0].x));
    if (same && !(series[0].x || []).some((v) => v != null)) for (const s of series) s.x = null;      // words along it: 1, 2, 3 ...
    const xs = same ? series[0].x || labels.map((_, i) => i + 1) : [...new Set(series.flatMap((s) => (s.x || []).filter((v) => v != null)))].sort((a, b) => a - b).slice(0, MAX_POINTS);
    if (!same) for (const s of series) { const at = new Map((s.x || []).map((v, i) => [v, s.values[i]])); s.values = xs.map((v) => at.get(v) ?? null); }
    settle(series.map((s) => s.values)).forEach((v, i) => { series[i].values = v; });
    [xNumbers] = settle([xs]);
    labels = xs.map((v) => String(v ?? ""));
    series = [{ name: "", values: xNumbers, unit: "" }, ...series];
    colours = ["transparent", ...colours];
  }
  const out = { type }, group = kid(main, "c:grouping")?.a.val || "";
  const across = type === "bar" && kid(main, "c:barDir")?.a.val === "bar";
  if (type === "bar") { out.type = across ? "column" : /stacked/i.test(group) ? "stacked" : "bar"; }
  if (/stacked/i.test(group) && out.type !== "stacked" && type !== "line") out.stacked = true;
  if (group === "percentStacked") {
    const total = labels.map((_, i) => series.reduce((a, s) => a + Math.abs(s.values[i] || 0), 0));
    for (const s of series) { s.values = s.values.map((v, i) => (v == null || !total[i] ? null : v / total[i])); s.unit = "%"; }
  }
  // PowerPoint stacks bars across from the bottom up
  if (across && kid(plot, "c:catAx", "c:scaling", "c:orientation")?.a.val !== "maxMin") { labels.reverse(); for (const s of series) { while (s.values.length < n) s.values.push(null); s.values.reverse(); } if (!out.stacked && series.length > 1) { series.reverse(); colours.reverse(); } }
  const shown = series.slice(xNumbers ? 1 : 0), one = shown.length === 1 ? shown[0].name : "";
  const t = title || (kid(chart, "c:title") && !on(kid(chart, "c:autoTitleDeleted")?.a.val) ? one : "");
  if (t) out.title = t.slice(0, 200);
  if (!kid(chart, "c:legend") || (xNumbers && shown.length < 2)) out.legend = false;
  const unit = shown.every((s) => s.unit === shown[0].unit) ? shown[0].unit : "";
  const size = Math.max(0, ...within(root, "a:defRPr").slice(0, 40).filter((r) => r.a.sz).map((r) => num(r.a.sz) / 100).filter((v) => v > 0 && v < 40).slice(0, 1));
  return { kind: name, title: t, chart: out, data: { labels, series: series.map(({ name: nm, values, unit: u }) => ({ name: nm, values, unit: u })), unit, ...(xNumbers ? { xNumbers } : {}) }, colours, size, notes };
}
// What a chart that can't be drawn holds, as rows: for whoever makes it again.
function tableOf(g) {
  const sers = kids(g, "c:ser").slice(0, MAX_SERIES), cat = sers.map((s) => points(kid(s, "c:cat"), true)).find(Boolean)?.list;
  const cols = sers.map((s, i) => ({ name: wordsOf(kid(s, "c:tx")) || `Series ${i + 1}`, values: points(kid(s, "c:val"), false)?.list || [] })).filter((s) => s.values.length);
  return cols.length ? { labels: cat || cols[0].values.map((_, i) => String(i + 1)), series: cols } : null;
}

// Drawn small and shown large, so its words are as big as the slide's. w, h in slide pixels; pt: pixels in a point.
export function chartPicture(c, { w, h, pt, ink, muted, line, font }) {
  // never larger than 4000 either way: an axis has a line every 70
  const k = Math.max(clamp(((c.size || 12) * pt) / 11, 1, Math.max(1, Math.min(w / 150, h / 100))), w / 4000, h / 4000);
  const svg = chartSvg(c.chart, c.data, { w: Math.round((w / k) * 100) / 100, h: Math.round((h / k) * 100) / 100, ink, muted, line, bg: "transparent", font });
  const own = new Map(PALETTE.map((p, i) => [p, c.colours[i % Math.max(1, c.colours.length)] || p]));
  return svg.replace(/(fill|stroke)="(#[0-9a-f]{6})"/g, (m, a, v) => (own.has(v) ? `${a}="${own.get(v)}"` : m));
}
export { PALETTE };
