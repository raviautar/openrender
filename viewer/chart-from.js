// A chart on a slide that an agent asks for in a line of html, drawn here: an empty <svg data-oa-chart='{...}'> with its
// numbers (labels, series) or with where they are in a sheet (from: {sheet, range}). It becomes the drawn chart of
// viewer/slide-chart.js, so PowerPoint out makes it a real chart and the page's Edit chart opens it. A chart from a sheet
// keeps from, and the numbers it was drawn with: when the sheet says otherwise, the deck says so (stale) and can draw
// it again (redraw). Runs in Node (the MCP tools) and in the browser (the deck's page).
//
// from: {sheet: its id, tab?: a tab's name, range: "A1:C11" or "A1:A11, E1:E11" (columns side by side, row by row)}.
// The first row names the series, the first column labels the points, as in the chart editor's table.

import { chartSvg } from "./chart-draw.js";
import { chartSpec } from "./slide-chart.js";
import { valueCell } from "./doc-art.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const unesc = (s) => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const KINDS = new Set(["bar", "column", "stacked", "line", "area", "pie"]);

// An <svg data-oa-chart> tag in html: {at, end, attrs (the rest of its attributes), spec, empty: nothing drawn in it yet}.
export function chartTags(html) {
  const out = [], re = /<svg\b([^>]*?)\sdata-oa-chart\s*=\s*("([^"]*)"|'([^']*)')([^>]*)>([\s\S]*?)<\/svg>/gi;
  for (let m; (m = re.exec(html));) {
    let spec = null;
    try { spec = JSON.parse(unesc(m[3] ?? m[4])); } catch {}
    out.push({ at: m.index, end: m.index + m[0].length, attrs: `${m[1]} ${m[5]}`.replace(/\s+/g, " ").trim(), spec, empty: !m[6].trim() });
  }
  return out;
}

const fromOf = (spec) => {
  const f = spec?.from;
  if (!f || typeof f !== "object" || typeof f.sheet !== "string" || typeof f.range !== "string") return null;
  return { sheet: f.sheet, ...(typeof f.tab === "string" && f.tab ? { tab: f.tab } : {}), range: f.range.replace(/\s+/g, "") };
};
export const chartFrom = fromOf;

// The rows a from names: each range read with get(tab, range) -> rows of shown values, or {rows, values} (what the cells
// hold), side by side. A number is the value its cell holds, never its look (shown rounded, in brackets): valueCell.
export async function rowsFrom(from, get) {
  const parts = from.range.split(",").filter(Boolean);
  const got = [];
  for (const r of parts) {
    const g = await get(from.tab || null, r);
    got.push(Array.isArray(g) || !g ? g || [] : (g.rows || []).map((row, i) => row.map((s, k) => valueCell(s, g.values?.[i]?.[k]))));
  }
  const n = Math.max(0, ...got.map((g) => g.length));
  return Array.from({ length: n }, (_, i) => got.flatMap((g) => (g[i] || []).map((v) => String(v ?? ""))));
}

// What the chart holds once its numbers are known: the sheet's (from), else the ones given. null: nothing to draw.
export function specWith(spec, rows) {
  const type = KINDS.has(spec?.type) ? spec.type : "bar", title = String(spec?.title ?? "").slice(0, 200);
  let made;
  if (rows) made = chartSpec(rows, { type, title });
  else if (Array.isArray(spec?.labels) && Array.isArray(spec?.series)) {
    const series = spec.series.map((s) => ({ name: String(s?.name ?? ""), values: (Array.isArray(s?.values) ? s.values : []).map((v) => (v == null || v === "" ? null : Number(v))), ...(s?.unit ? { unit: String(s.unit) } : {}) }));
    made = series.some((s) => s.values.some((v) => Number.isFinite(v))) ? { type, title, labels: spec.labels.map((l) => String(l ?? "")), series, ...(spec.unit ? { unit: String(spec.unit) } : {}) } : null;
  } else made = null;
  if (!made) return null;
  const from = fromOf(spec);
  return { ...made, ...(spec.colours ? { colours: spec.colours } : {}), ...(from ? { from } : {}) };
}

// The drawn <svg>, as big as the tag asked (width, height; else 1600 x 700), its other attributes kept.
export function drawTag(attrs, spec, look = {}) {
  const num = (k) => Number(new RegExp(`(?:^|\\s)${k}\\s*=\\s*["']?(\\d+(?:\\.\\d+)?)`).exec(attrs)?.[1]) || Number(new RegExp(`${k}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`).exec(/style\s*=\s*"([^"]*)"/.exec(attrs)?.[1] || "")?.[1]) || 0;
  const w = Math.round(Math.max(160, num("width") || 1600)), h = Math.round(Math.max(100, num("height") || 700));
  const k = Math.max(1, (look.slideW || 1920) / 720);
  const inner = chartSvg({ type: spec.type, title: spec.title, quiet: true }, { labels: spec.labels, series: spec.series, unit: spec.unit || "" },
    { w: Math.round(w / k), h: Math.round(h / k), ink: look.ink || "#152038", muted: look.muted || "#5b6886", line: look.line || "#dbe4f3", font: look.font || "Public Sans, system-ui, sans-serif", ...(spec.colours ? { colours: spec.colours } : {}) });
  const keep = attrs.replace(/(?:^|\s)(?:width|height|viewBox|xmlns|role|aria-label|font-family)\s*=\s*("[^"]*"|'[^']*'|\S+)/gi, "").trim();
  const alt = `${spec.title || "Chart"}: ${spec.series.map((s) => s.name).filter(Boolean).join(", ")}`.slice(0, 300);
  return inner.replace(/^<svg ([^>]*?)width="[^"]*" height="[^"]*"/, (m, a) => `<svg ${a}width="${w}" height="${h}"${keep ? " " + keep : ""} role="img" aria-label="${esc(alt)}" data-oa-chart="${esc(JSON.stringify(spec))}"`);
}

// Every empty chart tag in html drawn: get(sheet, tab, range) reads a sheet's shown rows. -> {html, drawn, problems}
export async function drawCharts(html, { get, look } = {}) {
  const tags = chartTags(html);
  if (!tags.some((t) => t.empty)) return { html, drawn: 0, problems: [] };
  let out = "", last = 0, drawn = 0;
  const problems = [];
  for (const t of tags) {
    if (!t.empty) continue;
    const from = fromOf(t.spec);
    let rows = null;
    if (from) {
      try { rows = await rowsFrom(from, (tab, range) => get(from.sheet, tab, range)); } catch (e) { problems.push(`the chart from ${from.sheet} ${from.range}: ${e.message}`); continue; }
    }
    const spec = t.spec && specWith(t.spec, rows);
    if (!spec) { problems.push(from ? `nothing in ${from.range} is a number (the first row names the lines, the first column labels the points)` : "a chart needs labels and series with numbers, or from: {sheet, range}"); continue; }
    out += html.slice(last, t.at) + drawTag(t.attrs, spec, look);
    last = t.end;
    drawn++;
  }
  return { html: out + html.slice(last), drawn, problems };
}

// A chart from a sheet whose numbers the sheet no longer has: what differs, in a few words ("Oct, Waiting list: 171 → 183"), or [].
export function changesOf(spec, now) {
  if (!now) return ["its numbers can't be read from the sheet now"];
  const out = [];
  const nameOf = (s, i) => s?.name || `series ${i + 1}`;
  if (now.labels.length !== spec.labels.length || now.series.length !== spec.series.length) out.push(`${now.labels.length} points in ${now.series.length} lines now (was ${spec.labels.length} in ${spec.series.length})`);
  now.series.forEach((s, i) => s.values.forEach((v, j) => {
    const was = spec.series[i]?.values?.[j];
    if (out.length < 4 && (was ?? null) !== (v ?? null) && !(Number.isFinite(was) && Number.isFinite(v) && Math.abs(was - v) < 1e-9)) out.push(`${now.labels[j] ?? j + 1}, ${nameOf(s, i)}: ${was ?? "none"} → ${v ?? "none"}`);
  }));
  now.labels.forEach((l, j) => { if (out.length < 4 && spec.labels[j] != null && String(spec.labels[j]) !== String(l)) out.push(`label ${j + 1}: ${spec.labels[j]} → ${l}`); });
  return out;
}

// The charts from sheets in a slide's html that the sheet now says otherwise: [{index, spec, now, changes}].
export async function staleCharts(html, get) {
  const out = [];
  const tags = chartTags(html);
  for (let i = 0; i < tags.length; i++) {
    const t = tags[i], from = fromOf(t.spec);
    if (!from || t.empty) continue;
    let now = null;
    try { now = specWith(t.spec, await rowsFrom(from, (tab, range) => get(from.sheet, tab, range))); } catch {}
    const changes = changesOf(t.spec, now);
    if (changes.length) out.push({ index: i, spec: t.spec, now, changes });
  }
  return out;
}

// The slide's html with its index-th chart drawn again with now's numbers, at the size and place it has.
export function redraw(html, index, now, look) {
  const t = chartTags(html)[index];
  if (!t || !now) return html;
  return html.slice(0, t.at) + drawTag(t.attrs.replace(/(?:^|\s)font-family="[^"]*"/g, ""), now, look) + html.slice(t.end);
}
