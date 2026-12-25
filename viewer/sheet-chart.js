// OpenRender sheet charts, drawn as SVG: bar (upright bars), column (bars across), line, area, stacked bars, pie and
// scatter. The data is a range (viewer/sheet-chart-range.js: also several blocks, also on other sheets): a header row of
// series names when its first row is text, dates or years, and a first column of labels when that column is. Rows picked
// one by one, and rows under a row of dates, are a series each. Axis steps are round numbers (1, 2, 2.5, 5 times a power of ten).

import { addr, colName, colIndex } from "./sheet-formula.js";
import { lastDataRow, filteredRows, foldedLines, totalsRow } from "./sheet-ops.js";
import { textDay, sameName, spellings } from "./sheet-table.js";
import { isDateFormat, isPercentFormat, dateKind, fromSerial } from "./sheet-format.js";
import { textWidth } from "./sheet-fit.js";
import { chartParts, partsText, rowSeries, GONE } from "./sheet-chart-range.js";
import { readPivot } from "./sheet-pivot.js";
import { chartSvg as drawChart, histogramBins, monthName, PALETTE, LEGEND_AROUND, legendAround } from "./chart-draw.js";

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

// A chart over a pivot table, or over what another formula fills (SORT, UNIQUE), from its names on: next month's data
// brings a product more, and the table has a row more. A chart made over all of it goes with it: chart.whole, "r" its rows
// as they are now ("R": its total too), then "c" its columns, when the pivot has one per month, say, and the chart all of
// those. false: over a part of it, as somebody picked it. None: made before this, so one that stops short says it (left).
//   wholeOf(engine, sid, range) -> "r" | "R" | "rc" | ... | false | null (over no such table)
export function fillUnder(engine, sid, parts) {
  let f = null;
  for (const { sheet, g } of parts) {
    const psid = sheet == null ? sid : engine.sheetId(sheet), o = psid && g.r2 > g.r1 ? engine.spillAt(psid, g.r1 + 1, g.c1) : null;
    if (!o?.area || o.r !== g.r1 || (f && (f.sid !== psid || f.c1 !== o.c))) return null;
    f ||= { sid: psid, r1: o.r, c1: o.c, r2: o.area.r2, c2: o.area.c2, f: o.f };
  }
  if (!f) return null;
  const p = readPivot(f.f), total = /^(grand )?total$/i.test(String(engine.value(f.sid, f.r2, f.c1) ?? "").trim());
  // wide: where its columns by month begin, after the labels and the sums over all of them
  return { ...f, row: total ? f.r2 - 1 : f.r2, wide: p?.col ? f.c1 + p.rows.length + p.values.length : null, what: p ? "pivot table" : "list" };
}
export function wholeOf(engine, sid, range) {
  const parts = chartParts(range), f = parts && fillUnder(engine, sid, parts), g = f && parts.at(-1).g;
  if (!f) return null;
  const end = Math.min(...parts.map((p) => p.g.r2));
  if (end < f.row) return false;
  return (end > f.row ? "R" : "r") + (f.wide != null && g.c1 <= f.wide && g.c2 === f.c2 ? "c" : "");
}
// -> the chart's parts as they are now; left: {n: rows of the table under the chart's last, range: with them}
function partsNow(engine, sid, chart, parts) {
  const f = chart.whole === false || chart.byRows ? null : fillUnder(engine, sid, parts), w = chart.whole;
  if (!f) return { parts };
  const to = (r2, wide) => parts.map((p, i) => ({ ...p, g: { ...p.g, r2, c2: wide && i === parts.length - 1 ? f.c2 : p.g.c2 } }));
  if (w) return { parts: to(w[0] === "R" ? f.r2 : f.row, w[1]) };
  const end = Math.max(...parts.map((p) => p.g.r2));
  return { parts, ...(end < f.row ? { left: { n: f.row - end, range: partsText(to(f.row)), of: f.what } } : {}) };
}

export const rangeNow = (engine, sid, chart) => { const made = chartParts(chart.range); return made && chart.whole ? partsText(partsNow(engine, sid, chart, made).parts) : chart.range; };

// Years in order, at least two: 2024, 2025, 2026.
const YEAR = /(^|[^\p{L}])(years?|yr|fy|jaar|jaartal|boekjaar|jahr|geschäftsjahr|années?|exercice)($|[^\p{L}])/iu;
const runs = (list) => list.length > 1 && list.every((x, i) => Number.isInteger(x) && x >= 1900 && x <= 2100 && (!i || (x - list[i - 1]) * (list[1] - list[0]) > 0));

// {labels: [text], series: [{name, values: [number|null], vec, col}], vecs, head, labelCol, corner, xNumbers?: [number],
// xDays?: true (they are days), missing?} from the cells as shown. range: a range as text, or the chart ({range, head?, labels?, byRows?}).
// hidden: rows of the chart's own sheet a filter hides, left out as a spreadsheet leaves them out, and so are rows and
// columns hidden by hand or in a closed group, unless the chart has hidden: true (the names and labels stay). sheet: the sheet's
// model, to leave out total rows at the bottom (rows that add up the rows above), as sorting keeps them at the bottom.
// sheets: every sheet's model by id, for the rows hidden on another sheet and its total rows. own: by what its reader
// sees of it (its `mine`), not by the filters everyone sees.
export function chartData(engine, sid, range, hidden = null, sheet = null, sheets = null, own = false) {
  const chart = range && typeof range === "object" ? range : { range };
  const made = chartParts(chart.range);
  if (!made) return { labels: [], series: [] };
  const { parts, left } = partsNow(engine, sid, chart, made), byRows = chart.byRows ?? rowSeries(parts);
  const { out: vecs, missing } = vectorsOf(engine, sid, parts, byRows);
  if (!vecs.length) return { labels: [], series: [], ...(missing != null ? { missing } : {}) };
  const rc = (v, i) => (byRows ? [v.k, v.at[i]] : [v.at[i], v.k]);
  const val = (v, i) => (i < v.at.length ? engine.value(v.sid, ...rc(v, i)) : null);
  const txt = (v, i) => (i < v.at.length ? engine.show(v.sid, ...rc(v, i)).text : "");
  const isText = (v) => typeof v === "string" && v !== "";
  const isYear = (x) => Number.isInteger(x) && x >= 1900 && x <= 2100;
  const isDate = (v, i) => typeof val(v, i) === "number" && isDateFormat(engine.show(v.sid, ...rc(v, i)).fmt);
  const first = vecs[0], rest = vecs.length > 1 ? vecs.slice(1) : vecs;
  // A header: text over the value columns, and no number among it but a year or a date ("Region, Sales, 2025"): with a
  // number it is a row of data ("North, n/a, 3"). A first column of words alone is labels, not a header ("Salaries,
  // 120000" is a row of data).
  let head = chart.head ?? (rest.some((v) => isText(val(v, 0))) && rest.every((v) => typeof val(v, 0) !== "number" || isYear(val(v, 0)) || isDate(v, 0)));
  // ...or years over the value columns ("Region, 2025, 2026") under a word in the first.
  if (chart.head == null && !head && vecs.length > 1 && first.at.length > 1) {
    if (isText(val(first, 0))) head = rest.every((v) => isYear(val(v, 0)));
    // the corner left empty: years that go up or down, over numbers that are no years
    else if (val(first, 0) == null || val(first, 0) === "") head = rest.length > 1 && runs(rest.map((v) => val(v, 0))) && !rest.every((v) => isYear(val(v, 1)));
    // ...or dates over numbers: time goes along the axis, so each row under them is a series
    if (!head && rest.every((v) => isDate(v, 0)) && !rest.every((v) => isDate(v, 1))) {
      if (chart.byRows == null && !byRows && rest.length > 1) return chartData(engine, sid, { ...chart, byRows: true }, hidden, sheet, sheets, own);
      head = true;
    }
  }
  const i0 = head ? 1 : 0;
  // total rows at the bottom go, each sheet's own (a waterfall keeps them: they stand on zero)
  if (!byRows && chart.type !== "waterfall") {
    for (const id of new Set(vecs.map((v) => v.sid))) {
      const S = id === sid ? sheet : sheets?.[id], mine = vecs.filter((v) => v.sid === id);
      if (!S) continue;
      const r1 = Math.min(...mine.map((v) => v.at[i0] ?? v.at.at(-1))), r2 = Math.max(...mine.map((v) => v.at.at(-1)));
      const end = lastDataRow(S, { r1, r2, c1: Math.min(...mine.map((v) => v.k)), c2: Math.max(...mine.map((v) => v.k)) }, r1);
      if (end < r2) for (const v of mine) v.at = v.at.filter((r) => r <= end);
    }
  }
  // rows inside that are no data: an empty row between groups, a row that adds up the rows above it ("Q1 subtotal",
  // =SUM(D5:D16)), as the dashboard and sort read a table (viewer/sheet-table.js); not when that would leave nothing
  if (!byRows && sheet && vecs.every((v) => v.sid === sid && v.at.length === vecs[0].at.length)) {
    const c1 = Math.min(...vecs.map((v) => v.k)), c2 = Math.max(...vecs.map((v) => v.k));
    const blank = (r) => vecs.every((v) => { const x = engine.value(sid, r, v.k); return x == null || x === ""; });
    // (a waterfall draws its totals: they stand on zero)
    const keep = vecs[0].at.map((r, i) => i < i0 || !(blank(r) || (chart.type !== "waterfall" && totalsRow(sheet, r, c1, c2, (y, c) => engine.value(sid, y, c)))));
    if (keep.some((k, i) => k && i >= i0)) for (const v of vecs) v.at = v.at.filter((_, i) => keep[i]);
  }
  const n = Math.max(...vecs.map((v) => v.at.length));
  // a first column of labels: text, or dates (numbers shown as dates), when there is more than one column
  let labelCol = false;
  if (vecs.length > 1) {
    if (chart.labels != null) labelCol = chart.labels;
    else {
      let text = 0;
      const filled = [];
      for (let i = i0; i < n; i++) { const v = val(first, i); if (v == null || v === "") continue; filled.push(i); if (isText(v) || isDate(first, i) || (typeof v === "number" && /[\/-]|[a-z]{3}/i.test(txt(first, i)) && !/^-?[\d.,]+$/.test(txt(first, i)))) text++; }
      labelCol = filled.length > 0 && text >= filled.length / 2;
      // ...or years one after the other, in any order under a word like Year (a scatter plots them as its x)
      if (!labelCol && chart.type !== "scatter") labelCol = (runs(filled.map((i) => val(first, i))) || (head && filled.length > 0 && YEAR.test(txt(first, 0)) && filled.every((i) => isYear(val(first, i))))) && filled.every((i) => /^\d{4}$/.test(txt(first, i).trim()));
    }
  }
  // a scatter over days: they are its x, not labels
  const xDays = chart.type === "scatter" && labelCol && vecs.length > 1 && (() => { const at = Array.from({ length: n - i0 }, (_, i) => i + i0).filter((i) => val(first, i) != null && val(first, i) !== ""); return at.length > 0 && at.every((i) => isDate(first, i) && dateKind(engine.show(first.sid, ...rc(first, i)).fmt) === "date"); })();
  if (xDays) labelCol = false;
  const gone = new Map();        // sheet -> {rows, cols}: what of it doesn't show
  const goneOn = (id) => {
    if (gone.has(id)) return gone.get(id);
    const S = id === sid ? sheet ?? sheets?.[id] : sheets?.[id], out = { rows: new Set((id === sid ? hidden : hidden && S ? filteredRows(S, id, engine.show, own ? S.mine : null) : null) || []), cols: new Set() };
    if (S && !chart.hidden) {
      for (const [k, r] of Object.entries(S.rows || {})) if (r?.hidden) out.rows.add(Number(k) - 1);
      for (const [k, c] of Object.entries(S.cols || {})) if (c?.hidden) out.cols.add(colIndex(k));
      for (const axis of ["rows", "cols"]) for (const k of foldedLines(S, axis, own ? S.mine?.folds : null)) out[axis].add(k);
    }
    gone.set(id, out);
    return out;
  };
  const [line, across] = byRows ? ["cols", "rows"] : ["rows", "cols"], hid = goneOn(first.sid)[line];
  const rowsIn = [];
  for (let i = i0; i < n; i++) if (!hid.has(first.at[i])) rowsIn.push(i);
  const labels = rowsIn.map((i) => (labelCol ? txt(first, i) : String(i - i0 + 1)));
  const series = [];
  for (const vec of labelCol ? vecs.slice(1) : vecs) {
    if (goneOn(vec.sid)[across].has(vec.k) && !(vec === first && chart.type === "scatter")) continue;
    const values = rowsIn.map((i) => { const v = val(vec, i); return typeof v === "number" ? v : typeof v === "boolean" ? Number(v) : null; });
    if (!values.some((v) => v != null)) continue;
    // a range from under the names: the word right above the numbers (before them, for a row) names them all the same
    const over = !head && chart.head == null && vec.at[0] > 0 ? vec.at[0] - 1 : null, at = byRows ? [vec.k, over] : [over, vec.k];
    const above = over != null && isText(engine.value(vec.sid, ...at)) ? over : null;
    series.push({ name: head ? txt(vec, 0) || (byRows ? String(vec.k + 1) : colName(vec.k)) : above != null ? engine.show(vec.sid, ...at).text : `Series ${series.length + 1}`, values, col: vec.k, vec, ...(above != null ? { above } : head ? {} : { unnamed: true }) });
  }
  // a scatter's x values: the first numeric column, when there is no label column
  const xNumbers = !labelCol && series.length > 1 ? series[0].values : null;
  // each series' unit, as its cells show it: a money sign before ($120K) or after it (" €": 120 Tsd. €) or a percent (a % that is only words behind the
  // number, 45"%", is none: 45 is no 4,500%); a bare number among them takes
  // theirs. The axis has one only when every series shares it.
  for (const s of series) {
    const units = new Set();
    s.values.forEach((v, i) => {
      if (v == null) return;
      const sh = engine.show(s.vec.sid, ...rc(s.vec, rowsIn[i])), t = sh.text.trim();
      const u = isPercentFormat(sh.fmt) ? "%" : (t.match(/^-?\(?([$€£¥])/) || [])[1] || (/\d\)?\s?([$€£¥])\)?$/.exec(t) || []).slice(1).map((x) => ` ${x}`)[0];
      if (u) units.add(u);
    });
    s.unit = units.size === 1 ? [...units][0] : "";
  }
  const ys = xNumbers ? series.slice(1) : series;
  const unit = ys.length && ys.every((s) => s.unit && s.unit === ys[0].unit) ? ys[0].unit : "";
  const out = { labels, series, ...(left ? { left } : {}), head, labelCol, vecs, byRows, corner: head ? txt(first, 0) : "", xNumbers, ...(xDays ? { xDays } : {}), unit, locale: engine.locale || "en-US" };
  if (!(chart.group && labelCol && !byRows)) return topOf(chart, out);
  // a date typed as text among the label's dates counts as that day, read the way the column writes its dates
  const dayFmt = rowsIn.map((i) => isDate(first, i) && engine.show(first.sid, ...rc(first, i)).fmt).find(Boolean) || "";
  const dmy = /^\W*d/i.test(dayFmt) ? true : /^\W*m/i.test(dayFmt) ? false : null;
  return topOf(chart, grouped(out, chart.group, (i) => { const v = val(first, rowsIn[i]); return typeof v === "string" ? textDay(v, out.locale, dmy) ?? v : v; }));
}

// The largest ones only (top: 10) or the smallest (top: -10), by the first series, the largest first; a label without a
// number isn't one of them. What isn't there is said in the title: d.top {n, of, low}.
const NO_TOP = new Set(["scatter", "histogram", "waterfall"]);
function topOf(chart, d) {
  const n = Math.abs(chart.top || 0), s = d.series[0];
  if (!n || !s || NO_TOP.has(chart.type)) return d;
  const low = chart.top < 0, at = s.values.map((v, i) => i).filter((i) => s.values[i] != null).sort((a, b) => (low ? s.values[a] - s.values[b] : s.values[b] - s.values[a]) || a - b), of = at.length;
  at.length = Math.min(n, of);
  return { ...d, labels: at.map((i) => d.labels[i]), series: d.series.map((x) => ({ ...x, values: at.map((i) => x.values[i]) })), top: { n: at.length, of, low } };
}

// Thousands of rows as their sums: one bar a label (each region once, in the order they first come), or one point a month
// (in time order, a date's month). The values of a series add up; a label with no number stays empty.
function grouped(d, by, labelValue) {
  const keys = new Map();      // key -> {label, at}
  const ways = by === "month" ? null : spellings(d.labels);      // "north" and "North " are North
  const keyOf = (i) => {
    if (by !== "month") { const t = d.labels[i]; if (t === "" || t == null) return null; const k = sameName(t); return [k, ways.get(k) || String(t).trim()]; }
    const v = labelValue(i);
    if (typeof v !== "number") return null;
    const t = fromSerial(v);
    return [t.y * 12 + t.m - 1, `${monthName(d.locale, t.m - 1)} ${t.y}`];
  };
  const at = d.labels.map((_, i) => { const k = keyOf(i); if (!k) return -1; if (!keys.has(k[0])) keys.set(k[0], { label: k[1], n: keys.size }); return k[0]; });
  let order = [...keys.keys()];
  if (by === "month") order = order.sort((a, b) => a - b);
  const index = new Map(order.map((k, i) => [k, i]));
  const series = d.series.map((s) => {
    const values = order.map(() => null);
    s.values.forEach((v, i) => { if (v == null || at[i] === -1) return; const j = index.get(at[i]); values[j] = (values[j] ?? 0) + v; });
    return { ...s, values };
  });
  return { ...d, labels: order.map((k) => keys.get(k).label), series, group: by, rows: d.labels.length };
}

// The chart's title: the one someone gave it, or (auto) one that follows its data.
export function titleOf(chart, d) { return chart.auto ? autoTitle(d) : chart.title; }

// A title from the columns: "Run km and Swim m by Day".
export function autoTitle(d) {
  if (!d.series.length) return "Chart";
  const names = d.series.map((s) => s.name.trim());
  const list = names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  const by = d.group === "month" ? "month" : d.labelCol ? d.corner : "";
  const most = d.top && d.top.n < d.top.of ? `, the ${d.top.n} ${d.top.low ? "smallest" : "largest"}` : "";
  return `${by ? `${list} by ${by}` : list}${most}`;
}

// Why a chart shows nothing.
const emptyWords = (chart, d) => (chart.range === GONE ? "The cells of this chart were deleted" : d.missing != null ? `There's no tab called “${d.missing}”` : `No numbers in ${chart.range}`);

// What a chart shows, in words, for whoever made it: "3 series (Revenue, Costs, Cash) over 12 labels (Jan … Dec)".
export function chartWords(chart, d) {
  if (!d.series.length) return emptyWords(chart, d);
  const some = (list, n) => (list.length <= n ? list.join(", ") : `${list.slice(0, n - 1).join(", ")}, … ${list.at(-1)}`);
  const ys = d.xNumbers && chart.type === "scatter" ? d.series.slice(1) : d.series;
  const over = d.labelCol ? `${d.labels.length} label${d.labels.length === 1 ? "" : "s"} (${d.labels.length > 1 ? `${d.labels[0]} … ${d.labels.at(-1)}` : d.labels[0]})` : `${d.labels.length} point${d.labels.length === 1 ? "" : "s"} without labels`;
  const unnamed = (d.top && d.top.n < d.top.of ? `, the ${d.top.n} ${d.top.low ? "smallest" : "largest"} of ${d.top.of} by ${d.series[0].name}` : "") + (d.series.some((s) => s.unnamed) ? `; to name ${d.series.length > 1 ? "the series" : "it"}, take the ${d.byRows ? "column" : "row"} with the names into the range` : "");
  if (chart.type === "waterfall") return `${d.labels.length} steps of ${d.series[0].name} (${some(d.labels, 4)}), each from where the one before ended; a row named Total, Net or End stands on zero${d.series.length > 1 ? `; a waterfall shows one series, so not ${some(d.series.slice(1).map((s) => s.name), 3)}` : ""}${unnamed}`;
  if (chart.type === "histogram") {
    const b = histogramBins(d), not = d.series.length > 1 ? `; a histogram counts one series, so not ${some(d.series.slice(1).map((s) => s.name), 3)}` : "";
    return b ? `How ${d.series[0].name} spreads: ${b.count} number${b.count === 1 ? "" : "s"} counted in ${b.values.length} bucket${b.values.length === 1 ? "" : "s"} (${some(b.labels, 4)}), each bar how many fall in it${not}${unnamed}` : `No numbers in ${d.series[0].name} to count${not}`;
  }
  if (chart.type === "radar") return `${ys.length} series (${some(ys.map((s) => s.name), 6)}) round ${d.labels.length} spokes (${some(d.labels, 6)})${d.labels.length < 3 ? "; a radar wants 3 labels or more" : ""}${unnamed}`;
  if (chart.type === "combo" && d.series.length > 1) return `${d.series.length - 1} series as bars (${some(d.series.slice(0, -1).map((s) => s.name), 5)}) and ${d.series.at(-1).name} as a line over them, one a ${d.byRows ? "row" : "column"}, over ${over}${unnamed}${manyRows(chart, d)}`;
  if (chart.type === "pie" || chart.type === "donut") return `${d.labels.length} slices of ${d.series[0].name} (${some(d.labels, 4)})${d.series.length > 1 ? `; a pie shows one series, so not ${some(d.series.slice(1).map((s) => s.name), 3)}` : ""}${unnamed}${manyRows(chart, d)}`;
  return `${ys.length} series (${some(ys.map((s) => s.name), 6)}), one a ${d.byRows ? "row" : "column"}, over ${ys.length && d.xNumbers && chart.type === "scatter" ? `${d.series[0].name} as x` : over}${unnamed}${manyRows(chart, d)}`;
}
// A chart of every row where the rows are a few labels again and again (a bar per order): how to sum them instead.
function manyRows(chart, d) {
  if (chart.group || d.group || !d.labelCol || d.byRows || d.labels.length <= 40 || chart.type === "scatter") return "";
  if (d.labels.every((l) => /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(l))) return `; that is one a day: group: "month" sums them by month`;
  const different = new Set(d.labels.filter((l) => l !== "")).size;
  return different * 4 <= d.labels.length ? `; the labels repeat (${different} different): group: "label" draws one ${chart.type === "pie" || chart.type === "donut" ? "slice" : chart.type === "line" || chart.type === "area" ? "point" : "bar"} each, summed` : "";
}

// The legend's items in lines that fit w: [[{i, name, x}]]. At most as many lines as leave the plot most of h. Names stand
// whole where they fit in those lines, else cut; when that is not enough, the last line ends in how many more there are.
function legendLines(items, w, h) {
  const most = Math.max(1, Math.floor((h * 0.4 - 8) / LEGEND_LINE));
  let lines = null;
  for (const longest of [w - 38, 260, 140]) if (!(lines = legendTry(items, w, most, Math.min(longest, w - 38))).at(-1).at(-1).more) break;
  return lines;
}
const cutTo = (name, wide) => { if (textWidth(name, 11) <= wide) return name; let s = name; while (s.length > 1 && textWidth(s + "…", 11) > wide) s = s.slice(0, -1); return s.replace(/[\ud800-\udbff]$/, "").trimEnd() + "…"; };
function legendTry(items, w, most, longest) {
  const lines = [[]];
  let x = 14;
  for (const [k, [n, i]] of items.entries()) {
    const name = cutTo(String(n).slice(0, 400), longest), wide = 14 + textWidth(name, 11);
    if (x > 14 && x + wide > w - 10) {
      if (lines.length === most) { lines.at(-1).push({ more: items.length - k, x }); break; }
      lines.push([]); x = 14;
    }
    lines.at(-1).push({ i, name, x });
    x += wide + 12;
  }
  // room for "+3 more" at the end of the last line
  const last = lines.at(-1);
  while (last.at(-1).more && last.length > 2 && last.at(-1).x + 46 > w) { const cut = last.splice(-2, 1)[0]; last.at(-1).more++; last.at(-1).x = cut.x; }
  return lines;
}
const LEGEND_LINE = 16;

// The chart as SVG text, w by h. The legend goes along the bottom, on as many lines as its names take; the plot above it
// gives up the room. A chart's legend: "right" or "left" (a column beside the plot) or "top" (lines under the title) stands
// there instead, as it did in PowerPoint or Excel.
export function chartSvg(chart, d, o) {
  if (chart.auto) chart = { ...chart, title: titleOf(chart, d) };      // a title that follows the data
  if (!d.series.length) return drawChart(chart, { ...d, empty: emptyWords(chart, d) }, o);
  const w = Number(o.w) > 0 ? Number(o.w) : 400, h = Number(o.h) > 0 ? Number(o.h) : 240;
  const pie = chart.type === "pie" || chart.type === "donut", names = pie ? d.labels.map((n, i) => [n, i]).filter(([, i]) => d.series[0].values[i] > 0) : d.series.map((s, i) => [s.name, i]).slice(chart.type === "scatter" && d.xNumbers ? 1 : 0);      // a scatter's x is no series; the others keep their colours
  if (chart.legend === false || chart.type === "waterfall" || chart.type === "histogram" || (!pie && names.length < 2) || !names.length) return drawChart(chart, d, o);
  if (LEGEND_AROUND.has(chart.legend)) {
    return legendAround(chart.legend, names, (s) => drawChart({ ...chart, legend: false, title: "" }, d, { ...o, ...s }), { w, h, title: chart.title ?? "", ink: o.ink, muted: o.muted, bg: o.bg, font: o.font,
      colour: (i) => o.colours?.[i % o.colours.length] || PALETTE[i % PALETTE.length], wide: (s) => textWidth(s, 11), lines: legendLines });
  }
  const lines = legendLines(names, w, h), room = 8 + lines.length * LEGEND_LINE;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const muted = esc(o.muted ?? "#5b6886"), bg = o.bg && o.bg !== "transparent" ? `<rect width="${w}" height="${h}" fill="${esc(o.bg)}"/>` : "";
  const legend = lines.flatMap((line, k) => {
    const y = h - 12 - (lines.length - 1 - k) * LEGEND_LINE;
    return line.map((it) => (it.more ? `<text x="${it.x.toFixed(1)}" y="${y}" font-size="11" fill="${muted}">+${it.more} more</text>`
      : `<rect x="${it.x.toFixed(1)}" y="${y - 8}" width="9" height="9" rx="2" fill="${esc(o.colours?.[it.i % o.colours.length] || PALETTE[it.i % PALETTE.length])}"/><text x="${(it.x + 14).toFixed(1)}" y="${y}" font-size="11" fill="${muted}">${esc(it.name)}</text>`));
  }).join("");
  const plot = drawChart({ ...chart, legend: false }, d, { ...o, w, h: h - room });
  return plot.replace(/^<svg[^>]*>/, (tag) => tag.replace(`0 0 ${w} ${h - room}"`, `0 0 ${w} ${h}"`).replace(` height="${h - room}"`, ` height="${h}"`) + bg).replace(/<\/svg>$/, `${legend}</svg>`);
}

// The cell a chart sits next to: the first empty column right of the data, its first row.
export function chartSpot(g) { return addr(g.r1, g.c2 + 2); }
