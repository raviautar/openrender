// OpenRender sheet charts, drawn as SVG: bar (upright bars), column (bars across), line, area, stacked bars, pie and
// scatter. The data is a range: a header row of series names when its first row is text, and a first column of labels
// when that column is text or dates. Axis steps are round numbers (1, 2, 2.5, 5 times a power of ten).

import { parseRange, addr, colName } from "./sheet-formula.js";
import { lastDataRow } from "./sheet-ops.js";

// The drawing itself is shared with docs.
export { PALETTE, CHART_LABELS, niceScale, withUnit, chartSvg } from "./chart-draw.js";

// {labels: [text], series: [{name, values: [number|null]}], xNumbers?: [number]} from the range as shown.
// hidden: rows a filter hides, left out as a spreadsheet leaves them out. sheet: the sheet's model, to leave out total
// rows at the bottom (rows that add up the rows above), as sorting keeps them at the bottom.
export function chartData(engine, sid, range, hidden = null, sheet = null) {
  const g = parseRange(range);
  if (!g) return { labels: [], series: [] };
  const b = engine.bounds(sid);
  let r2 = Math.min(g.r2, Math.max(g.r1, b.rows - 1));
  const c2 = Math.min(g.c2, Math.max(g.c1, b.cols - 1));
  const val = (r, c) => engine.value(sid, r, c);
  const txt = (r, c) => engine.show(sid, r, c).text;
  const isText = (v) => typeof v === "string" && v !== "";
  // A header: text over the value columns. A first column of words alone is labels, not a header ("Salaries,
  // 120000" is a row of data).
  let head = false;
  for (let c = c2 > g.c1 ? g.c1 + 1 : g.c1; c <= c2; c++) if (isText(val(g.r1, c))) head = true;
  // ...or years over the value columns ("Region, 2025, 2026") under a word in the first.
  if (!head && c2 > g.c1 && g.r2 > g.r1 && isText(val(g.r1, g.c1))) {
    let years = true;
    for (let c = g.c1 + 1; c <= c2; c++) { const v = val(g.r1, c); if (!(Number.isInteger(v) && v >= 1900 && v <= 2100)) years = false; }
    head = years;
  }
  const r0 = head ? g.r1 + 1 : g.r1;
  if (sheet) r2 = lastDataRow(sheet, { ...g, r2, c2 }, r0);
  // a first column of labels: text, or dates (numbers shown as dates), when there is more than one column
  let labelCol = false;
  if (c2 > g.c1) {
    let text = 0, n = 0;
    for (let r = r0; r <= r2; r++) { const v = val(r, g.c1); if (v == null || v === "") continue; n++; if (isText(v) || (typeof v === "number" && /[\/-]|[a-z]{3}/i.test(txt(r, g.c1)) && !/^-?[\d.,]+$/.test(txt(r, g.c1)))) text++; }
    labelCol = n > 0 && text >= n / 2;
    if (!labelCol && head && !isText(val(g.r1, g.c1)) && g.r1 !== r0) labelCol = false;
  }
  const labels = [];
  const rowsIn = [];
  for (let r = r0; r <= r2; r++) if (!hidden || !hidden.has(r)) rowsIn.push(r);
  for (const r of rowsIn) labels.push(labelCol ? txt(r, g.c1) : String(r - r0 + 1));
  const series = [];
  for (let c = labelCol ? g.c1 + 1 : g.c1; c <= c2; c++) {
    const values = [];
    let any = false;
    for (const r of rowsIn) { const v = val(r, c); const n = typeof v === "number" ? v : typeof v === "boolean" ? Number(v) : null; if (n != null) any = true; values.push(n); }
    if (!any) continue;
    series.push({ name: head ? txt(g.r1, c) || colName(c) : `Series ${series.length + 1}`, values, col: c });
  }
  // a scatter's x values: the first numeric column, when there is no label column
  const xNumbers = !labelCol && series.length > 1 ? series[0].values : null;
  // each series' unit, as its cells show it: a money sign before ($120K) or a percent; a bare number among them takes
  // theirs. The axis has one only when every series shares it.
  for (const s of series) {
    const units = new Set();
    s.values.forEach((v, i) => {
      if (v == null) return;
      const t = txt(rowsIn[i], s.col).trim();
      const u = /%$/.test(t) ? "%" : (t.match(/^-?\(?([$€£¥])/) || [])[1];
      if (u) units.add(u);
    });
    s.unit = units.size === 1 ? [...units][0] : "";
  }
  const ys = xNumbers ? series.slice(1) : series;
  const unit = ys.length && ys.every((s) => s.unit && s.unit === ys[0].unit) ? ys[0].unit : "";
  return { labels, series, head, labelCol, xNumbers, unit, range: { ...g, r2, c2 } };
}

// A title from the columns: "Run km and Swim m by Day".
export function autoTitle(d, engine, sid) {
  if (!d.series.length) return "Chart";
  const names = d.series.map((s) => s.name);
  const list = names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  const by = d.labelCol && d.head ? engine.show(sid, d.range.r1, d.range.c1).text : "";
  return by ? `${list} by ${by}` : list;
}

// The cell a chart sits next to: the first empty column right of the data, its first row.
export function chartSpot(g) { return addr(g.r1, g.c2 + 2); }
