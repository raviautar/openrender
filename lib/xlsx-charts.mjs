// OpenRender: a sheet's charts in an Excel file, as native Excel charts (DrawingML), written and read by our own
// code. Each chart is xl/charts/chartN.xml; a sheet's charts hang on one xl/drawings/drawingN.xml, anchored where the
// chart sits on the grid. Bar, column, stacked, line, area, pie and scatter go out with their title, the series names
// from the header row, the legend on or off and our colours; reading the file brings them back as ours.
//
//   writeCharts({model, engine, sid, refOf, chartNo}) -> {drawing, drawingRels, charts: [{n, xml}]} | null
//                                        (refOf(sid): the sheet's name in the file, as a formula writes it)
//   readCharts({get, sheetPath, sheet, own, names}) -> [chart]   (sheet: the sheet read so far, for its column widths and
//                                        row heights; own: its name; names: the named ranges a series may plot)
//   chartNotes(chart) -> [text]          what of a chart just read is drawn otherwise than in the file
//   settleCharts(model, engine)          the charts read, told which row holds names and which column labels where our
//                                        own reading of the cells would differ from the file's

import { addr, colName } from "../viewer/sheet-formula.js";
import { chartData, PALETTE } from "../viewer/sheet-chart.js";
import { waterfallSteps, WATERFALL, histogramBins, inkOn, decimalsOf } from "../viewer/chart-draw.js";
import { chartParts, partsText, GONE } from "../viewer/sheet-chart-range.js";
import { DEFAULT_W, DEFAULT_H } from "../viewer/sheet-ops.js";

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const C_NS = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const XDR_NS = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing";
export const REL_DRAWING = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing";
export const REL_CHART = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart";
export const CT_DRAWING = "application/vnd.openxmlformats-officedocument.drawing+xml";
export const CT_CHART = "application/vnd.openxmlformats-officedocument.drawingml.chart+xml";
const EMU = 9525;                 // EMUs in a pixel
const XL_COL = 64, XL_ROW = 20;   // Excel's own default column width and row height, in pixels

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const unesc = (s) => String(s).replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k === "lt") return "<"; if (k === "gt") return ">"; if (k === "quot") return '"'; if (k === "apos") return "'"; if (k === "amp") return "&";
  return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
});
const hex = (c) => String(c).replace(/^#/, "").toUpperCase();
// Runs of whole numbers in a row: [2, 3, 4, 7] -> [[2, 4], [7, 7]].
function runs(list) {
  const out = [];
  for (const i of list) { if (out.length && out.at(-1)[1] === i - 1) out.at(-1)[1] = i; else out.push([i, i]); }
  return out;
}
// A column's cells (a row's, for byRows) as Excel names them: Data!$B$2:$B$9, or (Data!$B$2:$B$4,Data!$B$7:$B$9).
function absRef(sheet, vec, at, byRows) {
  const cell = (i) => (byRows ? `$${colName(i)}$${vec.k + 1}` : `$${colName(vec.k)}$${i + 1}`);
  const list = runs(at).map(([a, b]) => `${sheet}!${a === b ? cell(a) : `${cell(a)}:${cell(b)}`}`);
  return list.length > 1 ? `(${list.join(",")})` : list[0] || GONE;
}

// ---------- writing

function strRef(f, list) {
  return `<c:strRef><c:f>${esc(f)}</c:f><c:strCache><c:ptCount val="${list.length}"/>${list.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join("")}</c:strCache></c:strRef>`;
}
function numRef(f, list) {
  return `<c:numRef><c:f>${esc(f)}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${list.length}"/>${list.map((v, i) => (v == null ? "" : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join("")}</c:numCache></c:numRef>`;
}
const fill = (color) => `<c:spPr><a:solidFill><a:srgbClr val="${hex(color)}"/></a:solidFill></c:spPr>`;
const lineFill = (color) => `<c:spPr><a:ln w="28575" cap="rnd"><a:solidFill><a:srgbClr val="${hex(color)}"/></a:solidFill><a:round/></a:ln></c:spPr>`;
const catAx = (id, cross, pos = "b") => `<c:catAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${pos}"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="${cross}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`;
const valAx = (id, cross, pos = "l", grid = true) => `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>${grid ? '<c:majorGridlines><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="DBE4F3"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>' : ""}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="${cross}"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`;

// Where a histogram keeps the cells it counts (an extension Excel leaves alone).
const HIST_EXT = "{6F1C2A4E-8B3D-4E5F-9A70-0D2C4B6E8F13}", HIST_NS = "urn:openrender:chart";

// where the legend stands, ours (along the bottom has no word: legend absent or true) <-> c:legendPos's val
const POS = { right: "r", top: "t", left: "l" }, SIDE = { r: "right", tr: "right", t: "top", l: "left" };

// One chart's chartN.xml, from the cells as the engine shows them. refOf(sid): the sheet's name as a formula writes it.
export function chartXml(ch, d, refOf) {
  const type = ch.type || "bar";
  // no numbers yet: the series go out all the same, so the chart fills when they come; no cells left: one series that
  // says #REF!, as Excel writes it
  const vecs = d.vecs || [];
  if (!d.series.length) d = { ...d, series: (vecs.length ? vecs.slice(d.labelCol ? 1 : 0) : [null]).map((vec) => ({ name: "", vec, values: vec ? d.labels.map(() => null) : [1] })) };
  // (ch.colours: a chart's own, as a slide's has them; a sheet's take the palette)
  const color = (i) => (/^#?[0-9a-f]{6}$/i.test(ch.colours?.[i] || "") ? ch.colours[i] : PALETTE[i % PALETTE.length]);
  const ref = (vec, from, to) => (vec ? absRef(refOf(vec.sid), vec, vec.at.slice(from, to), d.byRows) : GONE);
  const tx = (s, i) => (s.vec && (d.head || s.above != null) ? `<c:tx>${strRef(d.head ? ref(s.vec, 0, 1) : absRef(refOf(s.vec.sid), s.vec, [s.above], d.byRows), [s.name])}</c:tx>` : `<c:tx><c:v>${esc(s.name || `Series ${i + 1}`)}</c:v></c:tx>`);
  // Rows summed by label or by month, or the largest ones only: no chart of Excel's does that from the cells, and one that named
  // them would draw every row. So the numbers go out as they are now, and the cells and how they are taken in a note of ours,
  // from which the chart comes back as it was.
  const taken = !!(d.group || d.top) && type !== "histogram" && type !== "waterfall";
  const strLits = (list) => `<c:strLit><c:ptCount val="${list.length}"/>${list.map((t, i) => `<c:pt idx="${i}"><c:v>${esc(t)}</c:v></c:pt>`).join("")}</c:strLit>`;
  const numLits = (list) => `<c:numLit><c:formatCode>General</c:formatCode><c:ptCount val="${list.length}"/>${list.map((v, i) => (v == null ? "" : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join("")}</c:numLit>`;
  const from = (s) => (taken && s.vec && vecs[0] ? `<c:extLst><c:ext uri="${HIST_EXT}" xmlns:or="${HIST_NS}"><or:taken${d.group ? ` group="${d.group}"` : ""}${ch.top ? ` top="${ch.top}"` : ""}>${d.labelCol ? `<c:cat><c:strRef><c:f>${esc(ref(vecs[0], d.head ? 1 : 0))}</c:f></c:strRef></c:cat>` : ""}<c:val><c:numRef><c:f>${esc(ref(s.vec, d.head ? 1 : 0))}</c:f></c:numRef></c:val></or:taken></c:ext></c:extLst>` : "");
  const labels = taken ? strLits(d.labels) : d.labelCol ? strRef(ref(vecs[0], d.head ? 1 : 0), d.labels) : "";
  const cat = labels && `<c:cat>${labels}</c:cat>`;
  const val = (s, tag = "val") => taken ? `<c:${tag}>${numLits(s.values)}</c:${tag}>` : `<c:${tag}>${numRef(ref(s.vec, d.head ? 1 : 0), s.values)}</c:${tag}>`;
  // (Each part as a share of its bar: the axis is in percent.)
  const percent = ch.stacked === "percent", scale = (ax) => (percent ? ax.replace('formatCode="General"', 'formatCode="0%"') : ax);
  // A line's points as dots, as the page draws them (viewer/chart-draw.js) when there are 40 or fewer.
  const dots = (i) => (d.labels.length <= 40 ? `<c:marker><c:symbol val="circle"/><c:size val="5"/>${fill(color(i))}</c:marker>` : `<c:marker><c:symbol val="none"/></c:marker>`);
  // The values written on the chart (ch.values): Excel's data labels, over a bar, on a point, in a part of a stack.
  // (With the decimals the page gives them: 5.0 beside 5.3.)
  const code = (s) => { const n = s && !percent && !(s.unit ?? d.unit) ? decimalsOf(s.values) : 0; return n ? `#,##0.${"0".repeat(n)}` : ""; };
  const places = (s) => (code(s) ? `<c:numFmt formatCode="${code(s)}" sourceLinked="0"/>` : "");
  const shown = (i, { at = "", on = false, share = false, extra = "" } = {}) => (!ch.values ? "" : `<c:dLbls>${extra}${places(d.series[i])}<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${on ? `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr><a:solidFill><a:srgbClr val="${hex(inkOn(color(i)))}"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>` : ""}${at ? `<c:dLblPos val="${at}"/>` : ""}<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="${share ? 1 : 0}"/><c:showBubbleSize val="0"/></c:dLbls>`);
  let plot;
  if (type === "pie" || type === "donut") {
    const s = d.series[0], tag = type === "donut" ? "c:doughnutChart" : "c:pieChart", hole = type === "donut" ? '<c:holeSize val="58"/>' : "";
    const pts = d.labels.map((_, i) => `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/>${fill(color(i))}</c:dPt>`).join("");
    plot = s ? `<${tag}><c:varyColors val="1"/><c:ser><c:idx val="0"/><c:order val="0"/>${tx(s, 0)}${pts}${shown(0, { share: true })}${cat}${val(s)}${from(s)}</c:ser><c:firstSliceAng val="0"/>${hole}</${tag}>` : `<${tag}><c:varyColors val="1"/><c:firstSliceAng val="0"/>${hole}</${tag}>`;
  } else if (type === "waterfall") {
    // Excel's own waterfall is a newer kind of chart part; this is the classic way it was made before that: stacked
    // columns on an unseen base, coloured up, down and total, with the steps as numbers (they don't follow the cells).
    const steps = waterfallSteps(d), lit = (xs) => `<c:numLit><c:formatCode>General</c:formatCode><c:ptCount val="${xs.length}"/>${xs.map((x, i) => (x == null ? "" : `<c:pt idx="${i}"><c:v>${x}</c:v></c:pt>`)).join("")}</c:numLit>`;
    const base = steps.map((st) => (st ? Math.min(st.from, st.to) : null)), size = steps.map((st) => (st ? Math.abs(st.to - st.from) : null));
    const pts = steps.map((st, i) => (st ? `<c:dPt><c:idx val="${i}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/>${fill(st.total ? WATERFALL.total : st.to >= st.from ? WATERFALL.up : WATERFALL.down)}</c:dPt>` : "")).join("");
    // (a step down is kept as its size, so its label carries the minus)
    const downs = steps.map((st, i) => (st && !st.total && st.to < st.from ? `<c:dLbl><c:idx val="${i}"/><c:numFmt formatCode="&quot;-&quot;${code(d.series[0]) || "General"}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:dLblPos val="inEnd"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbl>` : "")).join("");
    const s = d.series[0];
    plot = `<c:barChart><c:barDir val="col"/><c:grouping val="stacked"/><c:varyColors val="0"/>`
      + `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Base</c:v></c:tx><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:invertIfNegative val="0"/>${cat}<c:val>${lit(base)}</c:val></c:ser>`
      + `<c:ser><c:idx val="1"/><c:order val="1"/>${s ? tx(s, 0) : "<c:tx><c:v>Step</c:v></c:tx>"}${fill(WATERFALL.up)}<c:invertIfNegative val="0"/>${pts}${shown(0, { at: "inEnd", extra: downs })}${cat}<c:val>${lit(size)}</c:val></c:ser>`
      + `<c:gapWidth val="60"/><c:overlap val="100"/><c:axId val="500"/><c:axId val="501"/></c:barChart>${catAx(500, 501)}${valAx(501, 500)}`;
  } else if (type === "histogram") {
    // Excel's own histogram is a newer kind of chart part; this is columns without gaps, the buckets and their counts as
    // they are now (they don't follow the cells). The cells counted go along in a note of ours, so the chart comes back.
    const s = d.series[0], b = s ? histogramBins(d) : null, labs = b?.labels || [], counts = b?.values || [];
    const strLit = `<c:strLit><c:ptCount val="${labs.length}"/>${labs.map((t, i) => `<c:pt idx="${i}"><c:v>${esc(t)}</c:v></c:pt>`).join("")}</c:strLit>`;
    const numLit = `<c:numLit><c:formatCode>General</c:formatCode><c:ptCount val="${counts.length}"/>${counts.map((x, i) => `<c:pt idx="${i}"><c:v>${x}</c:v></c:pt>`).join("")}</c:numLit>`;
    const of = s ? `<c:extLst><c:ext uri="${HIST_EXT}" xmlns:or="${HIST_NS}"><or:counts>${cat || ""}${val(s)}</or:counts></c:ext></c:extLst>` : "";
    plot = `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>`
      + (s ? `<c:ser><c:idx val="0"/><c:order val="0"/>${tx(s, 0)}${fill(color(0))}<c:invertIfNegative val="0"/>${shown(0, { at: "outEnd" })}<c:cat>${strLit}</c:cat><c:val>${numLit}</c:val>${of}</c:ser>` : "")
      + `<c:gapWidth val="0"/><c:axId val="500"/><c:axId val="501"/></c:barChart>${catAx(500, 501)}${valAx(501, 500)}`;
  } else if (type === "radar") {
    const sers = d.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}${lineFill(color(i))}${dots(i)}${cat}${val(s)}${from(s)}</c:ser>`).join("");
    plot = `<c:radarChart><c:radarStyle val="marker"/><c:varyColors val="0"/>${sers}<c:axId val="500"/><c:axId val="501"/></c:radarChart>${catAx(500, 501)}${valAx(501, 500)}`;
  } else if (type === "scatter") {
    const xs = d.xNumbers ? d.series[0] : null;
    const ys = xs ? d.series.slice(1) : d.series;
    const xVal = xs ? val(xs, "xVal") : labels && `<c:xVal>${labels}</c:xVal>`;
    const sers = ys.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/>${fill(color(i)).replace(/c:spPr/g, "c:spPr")}</c:marker>${xVal}${val(s, "yVal")}<c:smooth val="0"/>${from(s)}</c:ser>`).join("");
    plot = `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${sers}<c:axId val="500"/><c:axId val="501"/></c:scatterChart>${valAx(500, 501, "b", false)}${valAx(501, 500, "l")}`;
  } else if (type === "line") {
    const sers = d.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}${lineFill(color(i))}${dots(i)}${shown(i, { at: "t" })}${cat}${val(s)}<c:smooth val="0"/>${from(s)}</c:ser>`).join("");
    plot = `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers}<c:marker val="1"/><c:axId val="500"/><c:axId val="501"/></c:lineChart>${catAx(500, 501)}${valAx(501, 500)}`;
  } else if (type === "area") {
    const sers = d.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}${fill(color(i))}${shown(i)}${cat}${val(s)}${from(s)}</c:ser>`).join("");
    plot = `<c:areaChart><c:grouping val="${percent ? "percentStacked" : ch.stacked ? "stacked" : "standard"}"/><c:varyColors val="0"/>${sers}<c:axId val="500"/><c:axId val="501"/></c:areaChart>${catAx(500, 501)}${scale(valAx(501, 500))}`;
  } else {
    // bar: upright bars; column: bars across; stacked: upright bars on top of each other
    const across = type === "column";
    const stacked = type === "stacked" || !!ch.stacked;
    // a series with line: true is a line over upright bars (a target), on the same scale
    const combo = type === "combo" && d.series.length > 1 ? d.series.at(-1) : null;
    const over = (s) => (!!s?.line || s === combo) && !across && !percent;
    const sers = d.series.map((s, i) => (over(s) ? "" : `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}${fill(color(i))}<c:invertIfNegative val="0"/>${shown(i, stacked ? { at: "ctr", on: true } : { at: "outEnd" })}${cat}${val(s)}${from(s)}</c:ser>`)).join("");
    const lines = d.series.map((s, i) => (over(s) ? `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}${lineFill(color(i))}${dots(i)}${shown(i, { at: "t" })}${cat}${val(s)}<c:smooth val="0"/>${from(s)}</c:ser>` : "")).join("");
    plot = `<c:barChart><c:barDir val="${across ? "bar" : "col"}"/><c:grouping val="${percent ? "percentStacked" : stacked ? "stacked" : "clustered"}"/><c:varyColors val="0"/>${sers}<c:gapWidth val="${stacked ? 80 : 150}"/>${stacked ? '<c:overlap val="100"/>' : ""}<c:axId val="500"/><c:axId val="501"/></c:barChart>`
      + (lines ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${lines}<c:marker val="1"/><c:axId val="500"/><c:axId val="501"/></c:lineChart>` : "")
      + `${catAx(500, 501, across ? "l" : "b")}${scale(valAx(501, 500, across ? "b" : "l"))}`;
  }
  const title = ch.title ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1300" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="1300" b="1"/><a:t>${esc(ch.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>` : '<c:autoTitleDeleted val="1"/>';
  const legend = ch.legend !== false ? `<c:legend><c:legendPos val="${POS[ch.legend] || "b"}"/><c:overlay val="0"/></c:legend>` : "";
  return XML + `<c:chartSpace xmlns:c="${C_NS}" xmlns:a="${A_NS}" xmlns:r="${R_NS}"><c:roundedCorners val="0"/><c:chart>${title}<c:plotArea><c:layout/>${plot}</c:plotArea>${legend}<c:plotVisOnly val="${ch.hidden ? 0 : 1}"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:chartSpace>`;
}

// A point on the grid in pixels -> {col, colOff, row, rowOff} in Excel's sizes (its default column is 64 px, row 20 px).
function cellAt(S, x, y, excel) {
  const cw = (c) => { const v = S.cols?.[colName(c)]; return v?.hidden ? 0 : v?.w || (excel ? XL_COL : DEFAULT_W); };
  const rh = (r) => { const v = S.rows?.[String(r + 1)]; return v?.hidden ? 0 : v?.h || (excel ? XL_ROW : DEFAULT_H); };
  let col = 0, row = 0;
  while (col < 16383 && x >= cw(col)) { x -= cw(col); col++; }
  while (row < 1048575 && y >= rh(row)) { y -= rh(row); row++; }
  return { col, colOff: Math.round(x * EMU), row, rowOff: Math.round(y * EMU) };
}
function pxOf(S, col, row, excel) {
  let x = 0, y = 0;
  for (let c = 0; c < col; c++) { const v = S.cols?.[colName(c)]; x += v?.hidden ? 0 : v?.w || (excel ? XL_COL : DEFAULT_W); }
  for (let r = 0; r < row; r++) { const v = S.rows?.[String(r + 1)]; y += v?.hidden ? 0 : v?.h || (excel ? XL_ROW : DEFAULT_H); }
  return { x, y };
}

// A sheet's charts: its drawing, the drawing's rels and each chart's part.
export function writeCharts({ model, engine, sid, refOf, chartNo }) {
  const S = model.sheets[sid];
  const list = (S?.charts || []).filter((ch) => ch.range === GONE || chartParts(ch.range));
  if (!list.length || !engine) return null;
  const anchors = [], rels = [], charts = [];
  list.forEach((ch, i) => {
    const n = chartNo + i;
    const d = chartData(engine, sid, { ...ch, hidden: true }, null, S, model.sheets);      // every row: Excel leaves out the hidden ones itself
    charts.push({ n, xml: chartXml(ch, d, refOf) });
    rels.push(`<Relationship Id="rId${i + 1}" Type="${REL_CHART}" Target="../charts/chart${n}.xml"/>`);
    const p = /^([A-Z]+)(\d+)$/.exec(ch.at || "A1");
    const at = p ? { c: colIndexOf(p[1]), r: Number(p[2]) - 1 } : { c: 0, r: 0 };
    // where the chart's top left is in Excel's sizes: the same cell, the same offset into it
    const from = { col: at.c, colOff: Math.max(0, Math.round((ch.dx || 0) * EMU)), row: at.r, rowOff: Math.max(0, Math.round((ch.dy || 0) * EMU)) };
    const o = pxOf(S, at.c, at.r, true);
    const to = cellAt(S, o.x + Math.max(0, ch.dx || 0) + ch.w, o.y + Math.max(0, ch.dy || 0) + ch.h, true);
    const pos = (tag, q) => `<xdr:${tag}><xdr:col>${q.col}</xdr:col><xdr:colOff>${q.colOff}</xdr:colOff><xdr:row>${q.row}</xdr:row><xdr:rowOff>${q.rowOff}</xdr:rowOff></xdr:${tag}>`;
    anchors.push(`<xdr:twoCellAnchor editAs="oneCell">${pos("from", from)}${pos("to", to)}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Chart oa-${esc(ch.id)}" descr="${esc(ch.title || "Chart")}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(ch.w * EMU)}" cy="${Math.round(ch.h * EMU)}"/></xdr:xfrm><a:graphic><a:graphicData uri="${C_NS}"><c:chart xmlns:c="${C_NS}" xmlns:r="${R_NS}" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`);
  });
  return {
    drawing: XML + `<xdr:wsDr xmlns:xdr="${XDR_NS}" xmlns:a="${A_NS}">${anchors.join("")}</xdr:wsDr>`,
    drawingRels: XML + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`,
    charts,
  };
}
function colIndexOf(s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }

// ---------- reading

const attrs = (s) => { const o = {}; for (const m of String(s).matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]] = unesc(m[2] ?? m[3]); return o; };
// A part's relationships, their targets as paths in the file ("/": the package's own).
export const relsOf = (get, partPath) => {
  const i = partPath.lastIndexOf("/");
  const xml = get(`${partPath.slice(0, i)}/_rels/${partPath.slice(i + 1)}.rels`) || "";
  return [...xml.matchAll(/<(?:\w+:)?Relationship\b([^>]*?)\/?>/g)].map((m) => attrs(m[1])).map((a) => ({ id: a.Id, type: a.Type || "", target: resolve(partPath, a.Target || "") }));
};
function resolve(from, target) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = from.split("/").slice(0, -1).filter(Boolean);
  for (const seg of target.split("/")) { if (seg === "..") parts.pop(); else if (seg && seg !== ".") parts.push(seg); }
  return parts.join("/");
}
// A part's XML with the prefixes the reader looks for, whichever ones the program that wrote it picked.
const PREFIX = { [C_NS]: "c:", [A_NS]: "a:", [XDR_NS]: "xdr:", "http://schemas.openxmlformats.org/spreadsheetml/2006/main": "", "http://purl.oclc.org/ooxml/drawingml/chart": "c:", "http://purl.oclc.org/ooxml/drawingml/main": "a:", "http://purl.oclc.org/ooxml/drawingml/spreadsheetDrawing": "xdr:", "http://purl.oclc.org/ooxml/spreadsheetml/main": "" };
export function canonXml(xml) {
  if (!xml) return xml;
  const stack = [{}];
  return xml.replace(/<(\/?)([A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g, (m, end, pre = "", name, rest) => {
    let ns = stack.at(-1);
    if (!end) {
      for (const d of rest.matchAll(/\sxmlns(?::([\w.-]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) ns = { ...ns, [d[1] ? d[1] + ":" : ""]: PREFIX[d[2] ?? d[3]] };
      if (!rest.endsWith("/")) stack.push(ns);
    } else if (stack.length > 1) stack.pop();
    return `<${end}${ns[pre] ?? pre}${name}${rest}>`;
  });
}
const num = (xml, tag) => { const m = new RegExp(`<(?:xdr:)?${tag}>(-?\\d+)</(?:xdr:)?${tag}>`).exec(xml); return m ? Number(m[1]) : 0; };

// A sheet's charts from its drawing, as ours: {id, type, range, at, dx, dy, w, h, title?, legend?, stacked?}
export function readCharts({ get, sheetPath, sheet: S, own = null, names = {} }) {
  const out = [];
  for (const rel of relsOf(get, sheetPath)) {
    if (!/\/drawing$/.test(rel.type)) continue;
    const dxml = canonXml(get(rel.target));
    if (!dxml) continue;
    const drels = new Map(relsOf(get, rel.target).map((r) => [r.id, r]));
    for (const m of dxml.matchAll(/<xdr:(twoCellAnchor|oneCellAnchor|absoluteAnchor)\b[^>]*>([\s\S]*?)<\/xdr:\1>/g)) {
      const body = m[2];
      const cm = /<c:chart\b[^>]*\br:id="([^"]+)"/.exec(body);
      if (!cm) continue;
      const cr = drels.get(cm[1]);
      const cxml = cr && get(cr.target);
      if (!cxml) continue;
      const [read, ...more] = chartRead(cxml, { own, names }) || [];
      if (!read) continue;
      const { ch } = read;
      reads.set(ch, read);
      const fromXml = /<xdr:from>([\s\S]*?)<\/xdr:from>/.exec(body)?.[1] || "";
      const col = num(fromXml, "col"), row = num(fromXml, "row");
      ch.at = addr(row, col);
      ch.dx = Math.round(num(fromXml, "colOff") / EMU);
      ch.dy = Math.round(num(fromXml, "rowOff") / EMU);
      // the size: the frame's own (we write it), else the anchor's extent, else the span to its far corner
      const frame = /<a:ext\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/.exec(/<xdr:xfrm>([\s\S]*?)<\/xdr:xfrm>/.exec(body)?.[1] || "");
      const ext = /<xdr:ext\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/.exec(body);
      let w = 0, h = 0;
      if (frame && Number(frame[1]) > 0) { w = Number(frame[1]) / EMU; h = Number(frame[2]) / EMU; }
      else if (ext) { w = Number(ext[1]) / EMU; h = Number(ext[2]) / EMU; }
      else {
        const toXml = /<xdr:to>([\s\S]*?)<\/xdr:to>/.exec(body)?.[1] || "";
        const a = pxOf(S, col, row, true), b = pxOf(S, num(toXml, "col"), num(toXml, "row"), true);
        w = b.x + num(toXml, "colOff") / EMU - a.x - ch.dx; h = b.y + num(toXml, "rowOff") / EMU - a.y - ch.dy;
      }
      ch.w = Math.max(160, Math.min(2400, Math.round(w || 400)));
      ch.h = Math.max(120, Math.min(1600, Math.round(h || 240)));
      // Its own id is in its name; files from before have it where a screen reader reads (descr).
      const named = /<xdr:cNvPr\b[^>]*\b(?:name="Chart oa-|descr="oa:)([A-Za-z0-9_-]{1,40})"/.exec(body);
      ch.id = named ? named[1] : `c${out.length + 1}x`;
      out.push(ch);
      // its other charts, one under the other
      const { x, y } = pxOf(S, col, row, true);
      more.forEach((r, i) => {
        const at = cellAt(S, x + ch.dx, y + ch.dy + (i + 1) * (ch.h + 16), true);
        Object.assign(r.ch, { at: addr(at.row, at.col), dx: Math.round(at.colOff / EMU), dy: Math.round(at.rowOff / EMU), w: ch.w, h: ch.h, id: `c${out.length + 1}x` });
        reads.set(r.ch, r);
        out.push(r.ch);
      });
    }
  }
  return out;
}

// A chart part -> our chart's type, range, title, legend and stacking (null for a kind we don't draw).
export const chartFrom = (xml, opts) => chartRead(xml, opts)?.[0].ch || null;

const reads = new WeakMap();   // chart -> {ch, byRows, head, labels, notes}: what the file says about its direction, names and labels
export const chartNotes = (ch) => reads.get(ch)?.notes || [];

// [{ch, byRows, head, labels, notes}]: the chart, whether its series are rows, and whether its first row holds the series' names
// and its first column the labels. A scatter whose series stand over other x is a chart for each x: ours has one column of them.
function chartRead(text, { own = null, names = {} } = {}) {
  const xml = canonXml(text);
  const plot = /<c:plotArea\b[^>]*>([\s\S]*?)<\/c:plotArea>/.exec(xml)?.[1] || "";
  const kind = /<c:(barChart|bar3DChart|lineChart|line3DChart|areaChart|area3DChart|pieChart|pie3DChart|doughnutChart|scatterChart|radarChart)\b/.exec(plot)?.[1];
  if (!kind) return null;
  const ch = {}, notes = [];
  const grouping = /<c:grouping val="(\w+)"/.exec(plot)?.[1] || "";
  const stacked = /stacked/i.test(grouping) && (grouping === "percentStacked" ? "percent" : true);
  if (/^bar/.test(kind)) {
    const across = /<c:barDir val="bar"/.test(plot);
    ch.type = across ? "column" : stacked ? "stacked" : "bar";
    if (stacked && (across || stacked === "percent")) ch.stacked = stacked;
  } else if (/^line/.test(kind)) ch.type = "line";
  else if (/^area/.test(kind)) { ch.type = "area"; if (stacked) ch.stacked = stacked; }
  else if (/^doughnut/.test(kind)) ch.type = "donut";
  else if (/^pie/.test(kind)) ch.type = "pie";
  else if (kind === "radarChart") ch.type = "radar";
  else ch.type = "scatter";
  // data labels that show the values: the values stand on ours too
  if (!["scatter", "radar"].includes(ch.type) && /<c:dLbls>(?:(?!<\/c:dLbls>)[\s\S])*<c:showVal val="(?:1|true)"\/>/.test(plot)) ch.values = true;
  const groups = [...plot.matchAll(/<c:(\w+)Chart\b[^>]*>([\s\S]*?)<\/c:\1Chart>/g)].filter((m) => /<c:ser>/.test(m[2])), flat = (k) => k.replace("3D", "");
  // upright bars with lines after them, on one scale: bars and a line (a combo), when the line is one series, the last
  const kinds = new Set(groups.map((m) => flat(m[1])));
  const lineLast = () => { const line = groups.find((m) => flat(m[1]) === "line"), ords = (m) => [...m[2].matchAll(/<c:order val="(\d+)"/g)].map((x) => +x[1]); const lo = ords(line); return lo.length === 1 && groups.filter((m) => m !== line).flatMap(ords).every((o) => o < lo[0]); };
  const axes = (m) => [...m[2].matchAll(/<c:axId val="(\d+)"/g)].map((x) => x[1]).sort().join();
  if (ch.type === "bar" && !stacked && kinds.size === 2 && kinds.has("bar") && kinds.has("line") && new Set(groups.map(axes)).size === 1 && lineLast()) ch.type = "combo";
  else if (kinds.size > 1) notes.push(`it mixes kinds, and all of it is drawn as ${ch.type === "line" ? "lines" : ch.type === "area" ? "areas" : ch.type === "scatter" ? "dots" : "bars"}`);
  if (new Set(groups.map((m) => [...m[2].matchAll(/<c:axId val="(\d+)"/g)].map((x) => x[1]).sort().join()).filter(Boolean)).size > 1) notes.push("it has two scales, and all of it is drawn on one, so small numbers beside big ones lie flat");
  if (ch.type === "line" && stacked) notes.push("its lines are stacked, and here each starts from zero");
  const sers = [...plot.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map((m) => m[1]).map((x) => ({
    order: Number(/<c:order val="(\d+)"/.exec(x)?.[1] ?? 0),
    tx: cellsOf(x, "tx", names), cat: cellsOf(x, "cat", names) || cellsOf(x, "xVal", names), val: cellsOf(x, "val", names) || cellsOf(x, "yVal", names),
    name: unesc(/<c:tx>[\s\S]*?<c:v>([\s\S]*?)<\/c:v>[\s\S]*?<\/c:tx>/.exec(x)?.[1] ?? ""), x: xOf(x),
    bare: /^(bar|area)/.test(kind) && noFill(x), taken: /<or:taken\b([^>]*)>([\s\S]*?)<\/or:taken>/.exec(x),
  })).sort((a, b) => a.order - b.order);
  // A waterfall as OpenRender writes it (stacked columns on an unseen base, the steps as numbers): its cells again from the
  // steps' name and labels, which stay linked.
  if (ch.type === "stacked" && sers.length === 2 && sers[0].bare && !sers[0].val && sers[0].name === "Base" && !sers[1].val && sers[1].tx?.length === 1 && sers[1].cat?.length === 1) {
    const [tx, cat] = [sers[1].tx[0], sers[1].cat[0]];
    if (tx.g.r1 === tx.g.r2 && tx.g.c1 === tx.g.c2 && cat.g.c1 === cat.g.c2 && tx.g.r1 === cat.g.r1 - 1 && (tx.sheet ?? null) === (cat.sheet ?? null)) {
      ch.type = "waterfall";
      sers.splice(0, 2, { ...sers[1], bare: false, val: [{ sheet: tx.sheet, g: { r1: cat.g.r1, r2: cat.g.r2, c1: tx.g.c1, c2: tx.g.c1 } }] });
    }
  }
  // A histogram as OpenRender writes it (columns without gaps, the counts as numbers): its cells from our note.
  const counted = /<or:counts>([\s\S]*?)<\/or:counts>/.exec(plot)?.[1];
  if (ch.type === "bar" && sers.length === 1 && !sers[0].val && counted && /<c:gapWidth val="0"/.test(plot)) {
    const val = cellsOf(counted, "val", names);
    if (val) { ch.type = "histogram"; sers[0] = { ...sers[0], val, cat: cellsOf(counted, "cat", names) }; }
  }
  // Rows summed, or the largest only, as OpenRender writes them (the numbers as they were): the cells, and how, from our note.
  if (sers.length && sers.every((s) => s.taken && !s.val && cellsOf(s.taken[2], "val", names))) {
    const how = attrs(sers[0].taken[1]), top = Number(how.top);
    if (how.group === "label" || how.group === "month") ch.group = how.group;
    if (Number.isInteger(top) && top && Math.abs(top) <= 1000) ch.top = top;
    for (const s of sers) { s.val = cellsOf(s.taken[2], "val", names); s.cat = cellsOf(s.taken[2], "cat", names); }
  }
  const bare = sers.filter((s) => s.bare);
  if (bare.length) notes.push(`${bare.map((s) => `“${s.name || "a series"}”`).join(", ")} can't be seen in the file (it has no fill) and is drawn here`);
  const t = /<c:title>([\s\S]*?)<\/c:title>/.exec(xml.replace(/<c:plotArea\b[\s\S]*?<\/c:plotArea>/, ""))?.[1];
  if (t != null) {
    const words = [...t.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((x) => unesc(x[1])).join("") || unesc(/<c:v>([\s\S]*?)<\/c:v>/.exec(t)?.[1] ?? "");
    // a title left to Excel is the name of the only series
    if (words) ch.title = words; else if (sers.length === 1 && sers[0].name) ch.title = sers[0].name;
  }
  if (!/<c:legend\b/.test(xml)) ch.legend = false;
  else { const at = xml.search(/<c:legend\b/), end = xml.indexOf("</c:legend>", at), pos = /<c:legendPos\b([^>]*)\/?>/.exec(xml.slice(at, end < 0 ? at + 4000 : end)); const side = pos && SIDE[/\bval="(\w+)"/.exec(pos[1])?.[1] || "r"]; if (side) ch.legend = side; }
  if (/<c:plotVisOnly\b[^>]*\bval="(0|false)"/.test(xml)) ch.hidden = true;
  const sets = ch.type === "scatter" ? byX(sers) : [sers];
  if (sets.length > 1) notes.push(`its series have x of their own, so it is ${sets.length} charts here`);
  const made = sets.map((of) => {
    const at = of.some((s) => s.val) ? plotted(of, own) : null, one = { ...ch };
    if (at) { one.range = partsText(at.parts); if (at.byRows) one.byRows = true; }
    else if (sets.length === 1 && /<c:f>[^<]*#REF![^<]*<\/c:f>/.test(plot)) one.range = GONE;
    else return null;
    if (sets.length > 1) { const whose = of.map((s) => s.name).filter(Boolean).join(", "), title = [ch.title, whose].filter(Boolean).join(": ").slice(0, 200); if (title) one.title = title; }
    return { ch: one, byRows: !!at?.byRows, head: !!at?.head, labels: !!at?.labels, notes };
  }).filter(Boolean);
  return made.length ? made : null;
}

// Whether a series' bars are there to be seen: no fill of their own (its labels' and points' are not the series') and no outline.
function noFill(ser) {
  const own = /<c:spPr>([\s\S]*?)<\/c:spPr>/.exec(ser.replace(/<c:(dLbls|dPt|errBars|trendline|marker)\b[\s\S]*?<\/c:\1>/g, ""))?.[1] || "";
  return /^\s*<a:noFill\b/.test(own) && !/<a:ln\b[^>]*>\s*<a:(solid|grad)Fill/.test(own);
}

// A series' x as text, to tell two of them apart: its numbers, else its cells; "" for none and for words (both count 1, 2, 3).
function xOf(ser) {
  const part = /<c:xVal>([\s\S]*?)<\/c:xVal>/.exec(ser)?.[1];
  if (!part) return "";
  const pts = [...part.matchAll(/<c:pt\b[^>]*\bidx="(\d+)"[^>]*>\s*<c:v>([^<]*)<\/c:v>/g)];
  if (pts.length) return pts.some((m) => Number.isFinite(Number(m[2]))) && !/<c:strCache\b/.test(part) ? pts.map((m) => `${m[1]}:${Number(m[2])}`).join() : "";
  return /<c:f>([\s\S]*?)<\/c:f>/.exec(part)?.[1] || "";
}
// The series that share their x, together.
function byX(sers) {
  const sets = new Map();
  for (const s of sers) if (s.val) sets.set(s.x, [...(sets.get(s.x) || []), s]);
  if (sets.size < 2) return [sers];
  return [...sets].flatMap(([x, of]) => (x || of.some((s) => s.cat) ? [of] : of.map((s) => [s])));
}

// The cells one part of a series reads (its name, labels or values): [{sheet, g}], or null for none (or typed in).
function cellsOf(ser, tag, names) {
  const part = new RegExp(`<c:${tag}>([\\s\\S]*?)</c:${tag}>`).exec(ser)?.[1];
  const f = /<c:f>([\s\S]*?)<\/c:f>/.exec(part || "")?.[1];
  if (f == null) return null;
  const text = unesc(f).trim().replace(/^\((.*)\)$/, "$1");
  const named = Object.keys(names).find((n) => n.toLowerCase() === text.replace(/^(?:'(?:[^']|'')*'|[^!']*)!/, "").toLowerCase());
  return chartParts(named ? names[named].replace(/^=/, "") : text);
}

// Excel names each series' cells one by one; ours are blocks with the names on top and the labels first. -> {parts,
// byRows, head, labels}
function plotted(sers, own) {
  const same = (a, b) => (a == null ? a === b : b != null && a.toLowerCase() === b.toLowerCase());
  sers = sers.filter((s) => s.val);
  const multi = sers.flatMap((s) => s.val).find((p) => (p.g.r1 === p.g.r2) !== (p.g.c1 === p.g.c2));
  const one = sers[0];
  const byRows = multi ? multi.g.r1 === multi.g.r2 : !!one.tx && one.tx[0].g.r1 === one.val[0].g.r1 && one.tx[0].g.c1 < one.val[0].g.c1;
  const [k, k2, from, to] = byRows ? ["r1", "r2", "c1", "c2"] : ["c1", "c2", "r1", "r2"];
  // a column of cells; labels on several levels: the innermost
  const vec = (parts) => ({ sheet: parts[0].sheet, k: parts[0].g[k2], runs: parts.map((p) => [p.g[from], p.g[to]]) });
  const cols = sers.filter((s) => s.val.every((p) => p.g[k] === p.g[k2] && p.g[k] === s.val[0].g[k] && same(p.sheet, s.val[0].sheet))).map((s) => ({ ...vec(s.val), tx: s.tx?.[0] }));
  if (!cols.length) return null;
  const catOf = sers.find((s) => s.cat)?.cat;
  const cat = catOf ? vec(catOf) : null;
  // names: over the values, in the same column
  let head = cols.every((v) => v.tx && same(v.tx.sheet, v.sheet) && v.tx.g[k] === v.k && v.tx.g[from] < v.runs[0][0]);
  if (head && cat) {
    const i = same(cat.sheet, cols[0].sheet) ? cols[0].tx.g[from] : cat.runs[0][0] - 1;
    if (i < 0 || i >= cat.runs[0][0]) head = false; else cat.head = i;
  }
  const all = [...(cat ? [cat] : []), ...cols];
  for (const v of all) {
    if (!head) continue;
    const i = v.head ?? v.tx.g[from];
    if (i === v.runs[0][0] - 1) v.runs[0] = [i, v.runs[0][1]]; else v.runs.unshift([i, i]);
  }
  // columns side by side with the same rows are one block
  const blocks = [];
  for (const v of all) {
    const b = blocks.at(-1);
    if (b && same(b.sheet, v.sheet) && b.k2 === v.k - 1 && String(b.runs) === String(v.runs)) b.k2 = v.k;
    else blocks.push({ sheet: v.sheet, k: v.k, k2: v.k, runs: v.runs });
  }
  const parts = blocks.flatMap((b) => b.runs.map(([i, j]) => ({ sheet: b.sheet == null || same(b.sheet, own) ? null : b.sheet, g: byRows ? { r1: b.k, c1: i, r2: b.k2, c2: j } : { r1: i, c1: b.k, r2: j, c2: b.k2 } })));
  return { parts, byRows, head, labels: !!cat };
}

export function settleCharts(model, engine) {
  for (const [sid, S] of Object.entries(model.sheets)) for (const ch of S.charts) {
    const read = reads.get(ch);
    if (!read || ch.range === GONE) continue;
    const now = () => chartData(engine, sid, { ...ch, hidden: true }, null, S, model.sheets);
    if (!!now().byRows !== read.byRows) ch.byRows = read.byRows;
    if (now().head !== read.head) ch.head = read.head;
    const d = now();
    if (ch.type !== "scatter" && d.vecs?.length > 1 && d.labelCol !== read.labels) ch.labels = read.labels;
  }
}
