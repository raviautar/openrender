// OpenRender sheet charts, drawn as SVG: bar (upright bars), column (bars across), line, area, stacked bars, pie and
// scatter. The data is a range (viewer/sheet-chart-range.js: also several blocks, also on other sheets): a header row of
// series names when its first row is text, and a first column of labels when that column is text or dates. Axis steps are round numbers (1, 2, 2.5, 5 times a power of ten).

import { addr, colName } from "./sheet-formula.js";
import { lastDataRow, filteredRows } from "./sheet-ops.js";
import { chartParts, GONE } from "./sheet-chart-range.js";
import { chartSvg as drawChart } from "./chart-draw.js";

// The drawing itself is shared with docs.
export { PALETTE, CHART_LABELS, niceScale, withUnit } from "./chart-draw.js";

// What a chart plots, read as columns (as rows, for byRows): one vector per column, {sid, sheet (its name, null for the
// chart's own), k: the column, at: its rows in order}. missing: a sheet it names that isn't there.
function vectorsOf(engine, sid, parts, byRows) {
  const list = [];
  for (const p of parts) {
    const psid = p.sheet == null ? sid : engine.sheetId(p.sheet);
    if (!psid) return { out: [], missing: p.sheet };
    const g = p.g, b = engine.bounds(psid);
    const r2 = Math.min(g.r2, Math.max(g.r1, b.rows - 1)), c2 = Math.min(g.c2, Math.max(g.c1, b.cols - 1));
    const [k1, k2, from, to] = byRows ? [g.r1, r2, g.c1, c2] : [g.c1, c2, g.r1, r2];
    for (let k = k1; k <= k2; k++) list.push({ sid: psid, sheet: p.sheet, k, segs: [{ from, to }] });
  }
  // a column picked again further down carries on, when every column does: else it is one more series
  const on = [];
  for (const v of list) {
    const was = on.find((x) => x.sid === v.sid && x.k === v.k && x.segs.at(-1).to < v.segs[0].from);
    if (was) was.segs.push(v.segs[0]); else on.push({ ...v, segs: [...v.segs] });
  }
  const key = (v) => v.segs.map((s) => `${s.from}:${s.to}`).join();
  const out = on.every((v) => key(v) === key(on[0])) ? on : list;
  return { out: out.map(({ segs, ...v }) => ({ ...v, at: segs.flatMap((s) => Array.from({ length: s.to - s.from + 1 }, (_, i) => s.from + i)) })) };
}

// {labels: [text], series: [{name, values: [number|null], vec, col}], vecs, head, labelCol, corner, xNumbers?: [number],
// missing?} from the cells as shown. range: a range as text, or the chart ({range, head?, labels?, byRows?}).
// hidden: rows of the chart's own sheet a filter hides, left out as a spreadsheet leaves them out. sheet: the sheet's
// model, to leave out total rows at the bottom (rows that add up the rows above), as sorting keeps them at the bottom.
// sheets: every sheet's model by id, for the rows hidden on another sheet and its total rows.
export function chartData(engine, sid, range, hidden = null, sheet = null, sheets = null) {
  const chart = range && typeof range === "object" ? range : { range };
  const byRows = !!chart.byRows;
  const parts = chartParts(chart.range);
  if (!parts) return { labels: [], series: [] };
  const { out: vecs, missing } = vectorsOf(engine, sid, parts, byRows);
  if (!vecs.length) return { labels: [], series: [], ...(missing != null ? { missing } : {}) };
  const rc = (v, i) => (byRows ? [v.k, v.at[i]] : [v.at[i], v.k]);
  const val = (v, i) => (i < v.at.length ? engine.value(v.sid, ...rc(v, i)) : null);
  const txt = (v, i) => (i < v.at.length ? engine.show(v.sid, ...rc(v, i)).text : "");
  const isText = (v) => typeof v === "string" && v !== "";
  const first = vecs[0], rest = vecs.length > 1 ? vecs.slice(1) : vecs;
  // A header: text over the value columns. A first column of words alone is labels, not a header ("Salaries,
  // 120000" is a row of data).
  let head = chart.head ?? rest.some((v) => isText(val(v, 0)));
  // ...or years over the value columns ("Region, 2025, 2026") under a word in the first.
  if (chart.head == null && !head && vecs.length > 1 && first.at.length > 1 && isText(val(first, 0))) {
    head = rest.every((v) => { const x = val(v, 0); return Number.isInteger(x) && x >= 1900 && x <= 2100; });
  }
  const i0 = head ? 1 : 0;
  // total rows at the bottom go, each sheet's own
  if (!byRows) {
    for (const id of new Set(vecs.map((v) => v.sid))) {
      const S = id === sid ? sheet : sheets?.[id], mine = vecs.filter((v) => v.sid === id);
      if (!S) continue;
      const r1 = Math.min(...mine.map((v) => v.at[i0] ?? v.at.at(-1))), r2 = Math.max(...mine.map((v) => v.at.at(-1)));
      const end = lastDataRow(S, { r1, r2, c1: Math.min(...mine.map((v) => v.k)), c2: Math.max(...mine.map((v) => v.k)) }, r1);
      if (end < r2) for (const v of mine) v.at = v.at.filter((r) => r <= end);
    }
  }
  const n = Math.max(...vecs.map((v) => v.at.length));
  // a first column of labels: text, or dates (numbers shown as dates), when there is more than one column
  let labelCol = false;
  if (vecs.length > 1) {
    if (chart.labels != null) labelCol = chart.labels;
    else {
      let text = 0, all = 0;
      for (let i = i0; i < n; i++) { const v = val(first, i); if (v == null || v === "") continue; all++; if (isText(v) || (typeof v === "number" && /[\/-]|[a-z]{3}/i.test(txt(first, i)) && !/^-?[\d.,]+$/.test(txt(first, i)))) text++; }
      labelCol = all > 0 && text >= all / 2;
    }
  }
  const hid = byRows ? null : first.sid === sid ? hidden : hidden && sheets?.[first.sid] ? filteredRows(sheets[first.sid], first.sid, engine.show, null) : null;
  const rowsIn = [];
  for (let i = i0; i < n; i++) if (!hid || !hid.has(first.at[i])) rowsIn.push(i);
  const labels = rowsIn.map((i) => (labelCol ? txt(first, i) : String(i - i0 + 1)));
  const series = [];
  for (const vec of labelCol ? vecs.slice(1) : vecs) {
    const values = rowsIn.map((i) => { const v = val(vec, i); return typeof v === "number" ? v : typeof v === "boolean" ? Number(v) : null; });
    if (!values.some((v) => v != null)) continue;
    series.push({ name: head ? txt(vec, 0) || (byRows ? String(vec.k + 1) : colName(vec.k)) : `Series ${series.length + 1}`, values, col: vec.k, vec });
  }
  // a scatter's x values: the first numeric column, when there is no label column
  const xNumbers = !labelCol && series.length > 1 ? series[0].values : null;
  // each series' unit, as its cells show it: a money sign before ($120K) or a percent; a bare number among them takes
  // theirs. The axis has one only when every series shares it.
  for (const s of series) {
    const units = new Set();
    s.values.forEach((v, i) => {
      if (v == null) return;
      const t = txt(s.vec, rowsIn[i]).trim();
      const u = /%$/.test(t) ? "%" : (t.match(/^-?\(?([$€£¥])/) || [])[1];
      if (u) units.add(u);
    });
    s.unit = units.size === 1 ? [...units][0] : "";
  }
  const ys = xNumbers ? series.slice(1) : series;
  const unit = ys.length && ys.every((s) => s.unit && s.unit === ys[0].unit) ? ys[0].unit : "";
  return { labels, series, head, labelCol, vecs, byRows, corner: head ? txt(first, 0) : "", xNumbers, unit };
}

// A title from the columns: "Run km and Swim m by Day".
export function autoTitle(d) {
  if (!d.series.length) return "Chart";
  const names = d.series.map((s) => s.name);
  const list = names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  const by = d.labelCol ? d.corner : "";
  return by ? `${list} by ${by}` : list;
}

// Why a chart shows nothing.
const emptyWords = (chart, d) => (chart.range === GONE ? "The cells of this chart were deleted" : d.missing != null ? `There is no sheet “${d.missing}”` : `No numbers in ${chart.range}`);

// The chart as SVG text, w by h.
export const chartSvg = (chart, d, o) => drawChart(chart, d.series.length ? d : { ...d, empty: emptyWords(chart, d) }, o);

// The cell a chart sits next to: the first empty column right of the data, its first row.
export function chartSpot(g) { return addr(g.r1, g.c2 + 2); }
