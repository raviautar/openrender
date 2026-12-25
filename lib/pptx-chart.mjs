// OpenRender: a chart in a PowerPoint file as one of ours (viewer/sheet-chart.js), from the numbers the file keeps with it.
// Used by lib/pptx-read.mjs. No dependencies.
//
//   chartOf(xml tree) -> {kind (their name for it), chart: {type, title?, legend? (false, or "right" | "top" | "left"), stacked?}, data: {labels, series: [{name,
//                        values, unit, hidden?, line? (a line over the bars)}], unit, xNumbers, xDays, noKey: [places of names the key leaves out]},
//                        colours: [..], size, notes: [what is drawn otherwise]} | {kind, why}
//   chartPicture(c, {w, h, ...}) -> the <svg>, in the series' own colours
//
// The numbers stay on the element (data-oa-chart), so an agent can read them and draw the chart again.

import { kid, kids, within } from "./xml-read.mjs";
import { chartSvg, PALETTE } from "../viewer/sheet-chart.js";
import { num, clamp, colourIn, fillNode, css, on } from "./pptx-look.mjs";

const TYPES = { "c:barChart": "bar", "c:bar3DChart": "bar", "c:lineChart": "line", "c:line3DChart": "line", "c:areaChart": "area", "c:area3DChart": "area", "c:pieChart": "pie", "c:pie3DChart": "pie", "c:doughnutChart": "pie", "c:ofPieChart": "pie", "c:scatterChart": "scatter", "c:bubbleChart": "scatter", "c:radarChart": "line" };
const NAMES = { "c:radarChart": "radar", "c:stockChart": "stock", "c:surfaceChart": "surface", "c:surface3DChart": "surface", "c:bubbleChart": "bubble", "c:doughnutChart": "doughnut", "c:ofPieChart": "pie of pie" };
// drawn as ours of that kind: a doughnut as a donut, a radar as a radar (read as a pie and lines are)
const OURS = { "c:doughnutChart": "donut", "c:radarChart": "radar" };
const MAX_POINTS = 2000, MAX_SERIES = 40;
// where the legend stands: c:legendPos's val (r when it has none) as ours; along the bottom is ours without a word
const SIDES = { r: "right", tr: "right", t: "top", l: "left" };
const legendSide = (pos) => SIDES[pos ? pos.a.val || "r" : "b"];

// The points kept with a series' reference, by place: {list: [value | null], fmt, cut (there are more than fit), days (they
// are dates)}. text: as words. from0: the days to add, in a file that counts them from 1904.
function points(ref, text, from0 = 0) {
  const c = ref && (kid(ref, "c:numRef", "c:numCache") || kid(ref, "c:strRef", "c:strCache") || kid(ref, "c:numLit") || kid(ref, "c:strLit") || kid(ref, "c:multiLvlStrRef", "c:multiLvlStrCache"));
  if (!c) return null;
  const fmt = (kid(c, "c:formatCode")?.t || "").slice(0, 200);
  const from = c.n === "c:multiLvlStrCache" ? kid(c, "c:lvl") : c;
  const pts = kids(from, "c:pt"), count = Math.round(num(kid(c, "c:ptCount")?.a.val, pts.length)), n = clamp(count, 0, MAX_POINTS);
  const days = !!kid(c, "c:formatCode") && isDate(fmt), add = days ? from0 : 0;
  const out = new Array(n).fill(null);
  for (const p of pts) {
    const i = num(p.a.idx, -1), v = (kid(p, "c:v")?.t ?? "").slice(0, 200);
    if (!Number.isInteger(i) || i < 0 || i >= n) continue;
    out[i] = text ? (days ? dateOf(v, fmt, add) : shortNumber(v)) : v.trim() === "" || !Number.isFinite(Number(v)) ? null : clamp(Number(v) + add, -1e100, 1e100);
  }
  return { list: out, fmt, cut: count > MAX_POINTS, days };
}
const shortNumber = (v) => (/^-?\d+\.\d{6,}$/.test(v) ? String(Number(Number(v).toPrecision(8))) : v);
// Numbers so close together that a step between them is no step at all (an axis could never be drawn): one number.
function settle(list) {
  let lo = Infinity, hi = -Infinity;
  for (const v of list.flat()) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return hi > lo && hi - lo < 1e-12 * Math.max(Math.abs(lo), Math.abs(hi)) ? list.map((vs) => vs.map((v) => (v == null ? v : lo))) : list;
}
const isDate = (f) => /[ymd]/i.test(f.replace(/"[^"]*"|\[[^\]]*\]/g, "")) && !/[#0]/.test(f.replace(/"[^"]*"/g, ""));
function dateOf(v, fmt, add = 0) {
  const n = Number(v) + add;
  if (!Number.isFinite(n) || n < 1 || n > 2958465) return v;
  const d = new Date(Math.round((n - 25569) * 86400000)), M = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return !/d/i.test(fmt) ? (/m/i.test(fmt) ? `${M} ${d.getUTCFullYear()}` : String(d.getUTCFullYear())) : `${M} ${d.getUTCDate()}${/y/i.test(fmt) ? `, ${d.getUTCFullYear()}` : ""}`;
}
// The sign a format puts with its numbers. A percent in quotes or after a backslash is only a word: its numbers are no shares.
// [$€-407] is the euro as Germany writes it, [$-409] no money at all.
function unitOf(fmt) {
  const signs = fmt.replace(/\[[^\]]*\]/g, "");
  if (/%/.test(signs.replace(/"[^"]*"|\\./g, ""))) return "%";
  const own = [...fmt.matchAll(/\[\$([^\]-]*)(?:-[^\]]*)?\]/g)].map((m) => m[1].trim()).find(Boolean);
  if (own && own !== "%" && own.length <= 5) return /[\p{L}.]$/u.test(own) ? `${own} ` : own;
  return (/[$€£¥₹]/.exec(signs) || [""])[0];
}
const yes = (k) => !!k && (k.a.val == null || on(k.a.val));
// The labels' own format says something about the values only when it is the values they show.
function labelFormat(l) {
  const f = kid(l, "c:numFmt");
  return f && yes(kid(l, "c:showVal")) && !yes(kid(l, "c:showPercent")) && !on(f.a.sourceLinked) ? f.a.formatCode : null;
}
const wordsOf = (tx) => within(tx, "a:t").map((t) => t.t).join("").trim() || (kid(tx, "c:strRef") ? points(tx, true)?.list[0] : kid(tx, "c:v")?.t) || "";

const bareFill = (type, f) => (type === "bar" || type === "area") && f?.n === "a:noFill";

export function chartOf(root, look) {
  const chart = kid(root, "c:chart"), plot = kid(chart, "c:plotArea"), notes = [], from0 = yes(kid(root, "c:date1904")) ? 1462 : 0;
  const all = (plot?.c || []).filter((k) => /Chart$/.test(k.n));
  if (!all.length) return { kind: "chart", why: "it has nothing drawn in it" };
  const main = all.find((k) => TYPES[k.n]) || all[0], name = NAMES[main.n] || TYPES[main.n] || "chart";
  const title = kid(chart, "c:title") ? wordsOf(kid(chart, "c:title", "c:tx")) : "";
  if (!TYPES[main.n]) return { kind: name, title, why: `OpenRender has no ${name} chart`, table: tableOf(main, from0) };
  const type = TYPES[main.n], sers = [], drawn = [];
  // lines over upright bars (a target, say): ours draws those as lines too
  const upright = main.n === "c:barChart" && kid(main, "c:barDir")?.a.val !== "bar" && !/percent/i.test(kid(main, "c:grouping")?.a.val || "");
  const overBars = (g) => upright && g.n === "c:lineChart" && !/stacked/i.test(kid(g, "c:grouping")?.a.val || ""), asLine = new Set();
  let count = 0;
  for (const g of all) if (TYPES[g.n] && (TYPES[g.n] === "pie" ? g === main : type !== "pie" && type !== "scatter" ? TYPES[g.n] !== "scatter" : TYPES[g.n] === type)) { drawn.push(g); for (const s of kids(g, "c:ser")) if (count++ < MAX_SERIES) { sers.push(s); if (overBars(g)) asLine.add(s); } }
  if (count > MAX_SERIES) notes.push(`it has ${count} series, and the first ${MAX_SERIES} are drawn`);
  if (all.some((g) => g !== main && (TYPES[g.n] || g.n) !== type && !overBars(g))) notes.push(`it mixes kinds, and all of it is drawn as ${type === "bar" ? "bars" : `a ${type} chart`}`);
  const axes = new Set(drawn.filter((g) => kids(g, "c:ser").length).map((g) => kids(g, "c:axId").map((a) => a.a.val).sort().join()).filter(Boolean));
  if (type !== "pie" && axes.size > 1) notes.push("it has two scales, and all of it is drawn on one, so small numbers beside big ones lie flat");
  if (type === "line" && drawn.some((g) => /stacked/i.test(kid(g, "c:grouping")?.a.val || ""))) notes.push("its lines are stacked, and here each starts from zero");
  if (/3D/.test(main.n)) notes.push("it is drawn flat, not in 3D");
  if (NAMES[main.n] && !OURS[main.n]) notes.push(main.n === "c:bubbleChart" ? "its bubbles are dots of one size" : `it is drawn as a pie`);
  sers.sort((a, b) => num(kid(a, "c:order")?.a.val) - num(kid(b, "c:order")?.a.val));

  const cats = sers.map((s) => points(kid(s, "c:cat"), true, from0)).find(Boolean);
  // what the key leaves out, by place (a pie's are its slices)
  const unkeyed = drawn.length === 1 ? kids(kid(chart, "c:legend"), "c:legendEntry").filter((e) => yes(kid(e, "c:delete"))).map((e) => num(kid(e, "c:idx")?.a.val, -1)) : [];
  let cut = false, series = sers.map((s, i) => {
    const v = points(kid(s, "c:val") || kid(s, "c:yVal"), false);
    if (!v) return null;
    const pr = kid(s, "c:spPr"), f = fillNode(pr), l = fillNode(kid(pr, "a:ln"));
    const seen = bareFill(type, f) ? l : (type === "line" ? l : type === "scatter" ? fillNode(kid(s, "c:marker", "c:spPr")) || l : f) || f || l;
    // bars and areas without a fill are the gaps under a waterfall: they keep their place and aren't drawn
    const hidden = bareFill(type, f) && (!l || l.n === "a:noFill");
    const x = type === "scatter" ? points(kid(s, "c:xVal"), false, from0) : null;
    if (v.cut || x?.cut) cut = true;
    const c = seen?.n === "a:solidFill" ? colourIn(seen, look) : seen?.n === "a:gradFill" ? colourIn(kid(seen, "a:gsLst")?.c[0], look) : null;
    return { name: String(wordsOf(kid(s, "c:tx")) || `Series ${i + 1}`).slice(0, 200), values: v.list, unit: unitOf(labelFormat(kid(s, "c:dLbls")) || v.fmt), x: x?.list || null, days: !!x?.days, hidden, unkeyed: type !== "pie" && unkeyed.includes(i), colour: hidden ? "transparent" : c ? css({ ...c, a: 1 }) : null, ser: s, line: asLine.has(s) };
  }).filter((s) => s && s.values.some((v) => v != null));
  if (!series.length) return { kind: name, title, why: "its numbers aren't in the file" };
  if (cut) notes.push(`it has more points than the first ${MAX_POINTS.toLocaleString("en-US")} drawn here`);
  const accent = (i) => css({ ...(look.scheme.get(`accent${(i % 6) + 1}`) || { r: 61, g: 109, b: 242 }), a: 1 });
  let colours = series.map((s, i) => s.colour || accent(i)), xNumbers = null, xDays = false;

  const n = Math.max(cats?.list.length || 0, ...series.map((s) => s.values.length));
  let labels = Array.from({ length: n }, (_, i) => cats?.list[i] ?? (cats ? "" : String(i + 1)));
  if (type === "pie") {
    if (series.length > 1) notes.push("only its first ring is drawn");
    series = series.slice(0, 1);
    const own = new Map(kids(series[0].ser, "c:dPt").map((d) => { const f = fillNode(kid(d, "c:spPr")), c = f?.n === "a:solidFill" ? colourIn(f, look) : null; return [num(kid(d, "c:idx")?.a.val), c ? css({ ...c, a: 1 }) : null]; }));
    colours = labels.map((_, i) => own.get(i) || accent(i));
    const low = labels.map((l, i) => [l, series[0].values[i]]).filter(([, v]) => v < 0);
    if (low.length) notes.push(`a pie can't show numbers below zero, so these are left out: ${low.slice(0, 5).map(([l, v]) => `${l} (${v})`).join(", ")}${low.length > 5 ? ` and ${low.length - 5} more` : ""}`);
  }
  if (type === "scatter") {
    // one column of x for all, as ours has it: where each has its own, they stand under one another in it, with gaps
    const same = series.every((s) => String(s.x) === String(series[0].x));
    if (same && !(series[0].x || []).some((v) => v != null)) for (const s of series) s.x = null;      // words along it: 1, 2, 3 ...
    let xs = same ? series[0].x || labels.map((_, i) => i + 1) : null;
    if (!same) {
      // one series' points after the other's
      const most = Math.max(...series.map((s) => s.values.length));
      let each = most;
      while (series.reduce((a, s) => a + Math.min(each, s.values.length), 0) > MAX_POINTS) each--;
      if (each < most) notes.push(`it has more points than fit, and the first ${each.toLocaleString("en-US")} of each series are drawn`);
      const parts = series.map((s) => s.values.slice(0, each));
      xs = series.flatMap((s, k) => parts[k].map((_, i) => (s.x?.some((v) => v != null) ? s.x[i] ?? null : i + 1)));
      series.forEach((s, k) => { s.values = parts.flatMap((p, j) => (j === k ? p : p.map(() => null))); });
    }
    xDays = series.every((s) => s.days) && xs.some((v) => v != null);
    settle(series.map((s) => s.values)).forEach((v, i) => { series[i].values = v; });
    [xNumbers] = settle([xs]);
    labels = xs.map((v) => (v == null ? "" : xDays ? dateOf(v, "mdy") : String(v)));
    series = [{ name: "", values: xNumbers, unit: "" }, ...series];
    colours = ["transparent", ...colours];
  }
  const out = { type }, group = kid(main, "c:grouping")?.a.val || "";
  const across = type === "bar" && kid(main, "c:barDir")?.a.val === "bar";
  if (type === "bar") { out.type = across ? "column" : /stacked/i.test(group) ? "stacked" : "bar"; }
  if (OURS[main.n]) out.type = OURS[main.n];
  // PowerPoint's areas are filled, not tinted
  if (type === "area") out.solid = true;
  if (/stacked/i.test(group) && out.type !== "stacked" && type !== "line") out.stacked = true;
  if (group === "percentStacked") {
    const total = labels.map((_, i) => series.reduce((a, s) => a + Math.abs(s.values[i] || 0), 0));
    for (const s of series) { s.values = s.values.map((v, i) => (v == null || !total[i] ? null : v / total[i])); s.unit = "%"; }
  }
  // PowerPoint stacks bars across from the bottom up
  if (across && kid(plot, "c:catAx", "c:scaling", "c:orientation")?.a.val !== "maxMin") { labels.reverse(); for (const s of series) { while (s.values.length < n) s.values.push(null); s.values.reverse(); } if (!out.stacked && series.length > 1) { series.reverse(); colours.reverse(); } }
  const noKey = type === "pie" ? unkeyed.filter((i) => i >= 0 && i < labels.length) : series.flatMap((s, i) => (s.hidden || s.unkeyed ? [i] : []));
  const shown = series.slice(xNumbers ? 1 : 0), one = shown.length === 1 ? shown[0].name : "";
  const t = title || (kid(chart, "c:title") && !on(kid(chart, "c:autoTitleDeleted")?.a.val) ? one : "");
  if (t) out.title = t.slice(0, 200);
  if (!kid(chart, "c:legend") || (xNumbers && shown.length < 2)) out.legend = false;
  else { const side = legendSide(kid(chart, "c:legend", "c:legendPos")); if (side) out.legend = side; }
  if (type !== "scatter" && within(plot, "c:dLbls").some((l) => yes(kid(l, "c:showVal")))) out.values = true;
  const units = new Set(shown.filter((s) => !s.hidden).map((s) => s.unit)), unit = units.size === 1 ? [...units][0] : "";
  const size = Math.max(0, ...within(root, "a:defRPr").slice(0, 40).filter((r) => r.a.sz).map((r) => num(r.a.sz) / 100).filter((v) => v > 0 && v < 40).slice(0, 1));
  return { kind: name, title: t, chart: out, data: { labels, series: series.map(({ name: nm, values, unit: u, hidden, line }) => ({ name: nm, values, unit: u, ...(hidden ? { hidden } : {}), ...(line ? { line } : {}) })), unit, ...(xNumbers ? { xNumbers } : {}), ...(xDays ? { xDays } : {}), ...(noKey.length ? { noKey } : {}) }, colours, size, notes };
}
// What a chart that can't be drawn holds, as rows: for whoever makes it again.
function tableOf(g, from0) {
  const sers = kids(g, "c:ser").slice(0, MAX_SERIES), cat = sers.map((s) => points(kid(s, "c:cat"), true, from0)).find(Boolean)?.list;
  const cols = sers.map((s, i) => ({ name: wordsOf(kid(s, "c:tx")) || `Series ${i + 1}`, values: points(kid(s, "c:val"), false)?.list || [] })).filter((s) => s.values.length);
  return cols.length ? { labels: cat || cols[0].values.map((_, i) => String(i + 1)), series: cols } : null;
}

// Drawn small and shown large, so its words are as big as the slide's. w, h in slide pixels; pt: pixels in a point.
export function chartPicture(c, { w, h, pt, ink, muted, line, font }) {
  // never larger than 4000 either way: an axis has a line every 70
  const k = Math.max(clamp(((c.size || 12) * pt) / 11, 1, Math.max(1, Math.min(w / 150, h / 100))), w / 4000, h / 4000);
  const svg = chartSvg(c.chart, c.data, { w: Math.round((w / k) * 100) / 100, h: Math.round((h / k) * 100) / 100, colours: c.colours, ink, muted, line, bg: "transparent", font });
  return ownKey(svg, c.colours, new Set(c.data.noKey));
}
// The key in the same colours, without the names the file leaves out of it: those after them on their line move up (in
// a key that is one column, beside the plot, those under them).
const KEY = /<rect x="([\d.]+)" y="([\d.-]+)" width="9" height="9" rx="2" fill="([^"]*)"\/><text x="([\d.]+)" y="([\d.-]+)"([^>]*>[^<]*<\/text>)/g;
function ownKey(svg, colours, noKey) {
  const keys = [...svg.matchAll(KEY)], column = keys.length > 1 && new Set(keys.map((m) => m[1])).size === 1;
  let i = -1, gap = null, row = "", left = 0;
  return svg.replace(KEY, (m, x, y, fill, tx, ty, rest) => {
    // the names stand in the order of the series, each in its own colour (the drawing's, or the palette's without one)
    const at = i, own = (k) => [colours?.[k % (colours.length || 1)], PALETTE[k % PALETTE.length]].includes(fill);
    do i++; while (i < 300 && !own(i));
    if (i >= 300) { i = at; return m; }
    if (!column && y !== row) { row = y; left = 0; gap = null; }
    const along = Number(column ? y : x);
    if (gap != null) { left += along - gap; gap = null; }
    if (noKey.has(i)) { gap = along; return ""; }
    const to = (v) => (left ? (Number(v) - left).toFixed(1) : v);
    return column ? `<rect x="${x}" y="${to(y)}" width="9" height="9" rx="2" fill="${escColour(colours[i % colours.length] || fill)}"/><text x="${tx}" y="${to(ty)}"${rest}`
      : `<rect x="${to(x)}" y="${y}" width="9" height="9" rx="2" fill="${escColour(colours[i % colours.length] || fill)}"/><text x="${to(tx)}" y="${ty}"${rest}`;
  });
}
const escColour = (c) => String(c).replace(/[&<>"]/g, "");
export { PALETTE };
