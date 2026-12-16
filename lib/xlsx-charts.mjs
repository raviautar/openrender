// OpenRender: a sheet's charts in an Excel file, as native Excel charts (DrawingML), written and read by our own
// code. Each chart is xl/charts/chartN.xml; a sheet's charts hang on one xl/drawings/drawingN.xml, anchored where the
// chart sits on the grid. Bar, column, stacked, line, area, pie and scatter go out with their title, the series names
// from the header row, the legend on or off and our colours; reading the file brings them back as ours.
//
//   writeCharts({model, engine, sid, sheetName, chartNo, drawingNo}) -> {drawing, drawingRels, charts: [{n, xml}]} | null
//   readCharts({get, sheetPath, sheet}) -> [chart]   (sheet: the sheet read so far, for its column widths and row heights)

import { addr, colName, parseRange, rangeText, sheetRef } from "../viewer/sheet-formula.js";
import { chartData, PALETTE } from "../viewer/sheet-chart.js";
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
const absRef = (sheetName, g) => `${sheetRef(sheetName)}!${g.r1 === g.r2 && g.c1 === g.c2 ? `$${colName(g.c1)}$${g.r1 + 1}` : `$${colName(g.c1)}$${g.r1 + 1}:$${colName(g.c2)}$${g.r2 + 1}`}`;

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

// One chart's chartN.xml, from the cells as the engine shows them.
export function chartXml(ch, d, sheetName) {
  const type = ch.type || "bar";
  const g = d.range;
  const r0 = d.head ? g.r1 + 1 : g.r1;
  const rows = { r1: r0, r2: g.r2 };
  const color = (i) => PALETTE[i % PALETTE.length];
  const tx = (s, i) => (d.head ? `<c:tx>${strRef(absRef(sheetName, { r1: g.r1, c1: s.col, r2: g.r1, c2: s.col }), [s.name])}</c:tx>` : `<c:tx><c:v>${esc(s.name || `Series ${i + 1}`)}</c:v></c:tx>`);
  const cat = d.labelCol ? `<c:cat>${strRef(absRef(sheetName, { ...rows, c1: g.c1, c2: g.c1 }), d.labels)}</c:cat>` : "";
  const val = (s, tag = "val") => `<c:${tag}>${numRef(absRef(sheetName, { ...rows, c1: s.col, c2: s.col }), s.values)}</c:${tag}>`;
  let plot;
  if (type === "pie") {
    const s = d.series[0];
    const pts = d.labels.map((_, i) => `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/>${fill(color(i))}</c:dPt>`).join("");
    plot = s ? `<c:pieChart><c:varyColors val="1"/><c:ser><c:idx val="0"/><c:order val="0"/>${tx(s, 0)}${pts}${cat}${val(s)}</c:ser><c:firstSliceAng val="0"/></c:pieChart>` : `<c:pieChart><c:varyColors val="1"/><c:firstSliceAng val="0"/></c:pieChart>`;
  } else if (type === "scatter") {
    const xs = d.xNumbers ? d.series[0] : null;
    const ys = xs ? d.series.slice(1) : d.series;
    const xVal = xs ? val(xs, "xVal") : d.labelCol ? `<c:xVal>${strRef(absRef(sheetName, { ...rows, c1: g.c1, c2: g.c1 }), d.labels)}</c:xVal>` : "";
    const sers = ys.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/>${fill(color(i)).replace(/c:spPr/g, "c:spPr")}</c:marker>${xVal}${val(s, "yVal")}<c:smooth val="0"/></c:ser>`).join("");
    plot = `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${sers}<c:axId val="500"/><c:axId val="501"/></c:scatterChart>${valAx(500, 501, "b", false)}${valAx(501, 500, "l")}`;
  } else if (type === "line") {
    const sers = d.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}${lineFill(color(i))}<c:marker><c:symbol val="none"/></c:marker>${cat}${val(s)}<c:smooth val="0"/></c:ser>`).join("");
    plot = `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers}<c:marker val="1"/><c:axId val="500"/><c:axId val="501"/></c:lineChart>${catAx(500, 501)}${valAx(501, 500)}`;
  } else if (type === "area") {
    const sers = d.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}${fill(color(i))}${cat}${val(s)}</c:ser>`).join("");
    plot = `<c:areaChart><c:grouping val="${ch.stacked ? "stacked" : "standard"}"/><c:varyColors val="0"/>${sers}<c:axId val="500"/><c:axId val="501"/></c:areaChart>${catAx(500, 501)}${valAx(501, 500)}`;
  } else {
    // bar: upright bars; column: bars across; stacked: upright bars on top of each other
    const across = type === "column";
    const stacked = type === "stacked" || !!ch.stacked;
    const sers = d.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}${fill(color(i))}<c:invertIfNegative val="0"/>${cat}${val(s)}</c:ser>`).join("");
    plot = `<c:barChart><c:barDir val="${across ? "bar" : "col"}"/><c:grouping val="${stacked ? "stacked" : "clustered"}"/><c:varyColors val="0"/>${sers}<c:gapWidth val="${stacked ? 80 : 150}"/>${stacked ? '<c:overlap val="100"/>' : ""}<c:axId val="500"/><c:axId val="501"/></c:barChart>${catAx(500, 501, across ? "l" : "b")}${valAx(501, 500, across ? "b" : "l")}`;
  }
  const title = ch.title ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1300" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="1300" b="1"/><a:t>${esc(ch.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>` : '<c:autoTitleDeleted val="1"/>';
  const legend = ch.legend !== false ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : "";
  return XML + `<c:chartSpace xmlns:c="${C_NS}" xmlns:a="${A_NS}" xmlns:r="${R_NS}"><c:roundedCorners val="0"/><c:chart>${title}<c:plotArea><c:layout/>${plot}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:chartSpace>`;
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
export function writeCharts({ model, engine, sid, sheetName, chartNo }) {
  const S = model.sheets[sid];
  const list = (S?.charts || []).filter((ch) => parseRange(ch.range));
  if (!list.length || !engine) return null;
  const anchors = [], rels = [], charts = [];
  list.forEach((ch, i) => {
    const n = chartNo + i;
    const d = chartData(engine, sid, ch.range, null, S);
    charts.push({ n, xml: chartXml(ch, d, sheetName) });
    rels.push(`<Relationship Id="rId${i + 1}" Type="${REL_CHART}" Target="../charts/chart${n}.xml"/>`);
    const p = /^([A-Z]+)(\d+)$/.exec(ch.at || "A1");
    const at = p ? { c: colIndexOf(p[1]), r: Number(p[2]) - 1 } : { c: 0, r: 0 };
    // where the chart's top left is in Excel's sizes: the same cell, the same offset into it
    const from = { col: at.c, colOff: Math.max(0, Math.round((ch.dx || 0) * EMU)), row: at.r, rowOff: Math.max(0, Math.round((ch.dy || 0) * EMU)) };
    const o = pxOf(S, at.c, at.r, true);
    const to = cellAt(S, o.x + Math.max(0, ch.dx || 0) + ch.w, o.y + Math.max(0, ch.dy || 0) + ch.h, true);
    const pos = (tag, q) => `<xdr:${tag}><xdr:col>${q.col}</xdr:col><xdr:colOff>${q.colOff}</xdr:colOff><xdr:row>${q.row}</xdr:row><xdr:rowOff>${q.rowOff}</xdr:rowOff></xdr:${tag}>`;
    anchors.push(`<xdr:twoCellAnchor editAs="oneCell">${pos("from", from)}${pos("to", to)}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="${esc(ch.title || `Chart ${i + 1}`)}" descr="${esc(`oa:${ch.id}`)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(ch.w * EMU)}" cy="${Math.round(ch.h * EMU)}"/></xdr:xfrm><a:graphic><a:graphicData uri="${C_NS}"><c:chart xmlns:c="${C_NS}" xmlns:r="${R_NS}" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`);
  });
  return {
    drawing: XML + `<xdr:wsDr xmlns:xdr="${XDR_NS}" xmlns:a="${A_NS}">${anchors.join("")}</xdr:wsDr>`,
    drawingRels: XML + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`,
    charts,
  };
}
function colIndexOf(s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }

// ---------- reading

const attrs = (s) => { const o = {}; for (const m of String(s).matchAll(/([\w:]+)="([^"]*)"/g)) o[m[1]] = unesc(m[2]); return o; };
const relsOf = (get, partPath) => {
  const i = partPath.lastIndexOf("/");
  const xml = get(`${partPath.slice(0, i)}/_rels/${partPath.slice(i + 1)}.rels`) || "";
  return [...xml.matchAll(/<Relationship\b([^>]*?)\/?>/g)].map((m) => attrs(m[1])).map((a) => ({ id: a.Id, type: a.Type || "", target: resolve(partPath, a.Target || "") }));
};
function resolve(from, target) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const seg of target.split("/")) { if (seg === "..") parts.pop(); else if (seg && seg !== ".") parts.push(seg); }
  return parts.join("/");
}
const num = (xml, tag) => { const m = new RegExp(`<(?:xdr:)?${tag}>(-?\\d+)</(?:xdr:)?${tag}>`).exec(xml); return m ? Number(m[1]) : 0; };

// A sheet's charts from its drawing, as ours: {id, type, range, at, dx, dy, w, h, title?, legend?, stacked?}
export function readCharts({ get, sheetPath, sheet: S }) {
  const out = [];
  for (const rel of relsOf(get, sheetPath)) {
    if (!/\/drawing$/.test(rel.type)) continue;
    const dxml = get(rel.target);
    if (!dxml) continue;
    const drels = new Map(relsOf(get, rel.target).map((r) => [r.id, r]));
    for (const m of dxml.matchAll(/<xdr:(twoCellAnchor|oneCellAnchor|absoluteAnchor)\b[^>]*>([\s\S]*?)<\/xdr:\1>/g)) {
      const body = m[2];
      const cm = /<c:chart\b[^>]*\br:id="([^"]+)"/.exec(body);
      if (!cm) continue;
      const cr = drels.get(cm[1]);
      const cxml = cr && get(cr.target);
      if (!cxml) continue;
      const ch = chartFrom(cxml);
      if (!ch) continue;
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
      const descr = /<xdr:cNvPr\b[^>]*\bdescr="oa:([A-Za-z0-9_-]{1,40})"/.exec(body);
      ch.id = descr ? descr[1] : `c${out.length + 1}x`;
      out.push(ch);
    }
  }
  return out;
}

// A chart part -> our chart's type, range, title, legend and stacking (null for a kind we don't draw).
export function chartFrom(xml) {
  const plot = /<c:plotArea\b[^>]*>([\s\S]*?)<\/c:plotArea>/.exec(xml)?.[1] || "";
  const kind = /<c:(barChart|bar3DChart|lineChart|line3DChart|areaChart|area3DChart|pieChart|pie3DChart|doughnutChart|scatterChart)\b/.exec(plot)?.[1];
  if (!kind) return null;
  const ch = {};
  const grouping = /<c:grouping val="(\w+)"/.exec(plot)?.[1] || "";
  const stacked = /stacked/i.test(grouping);
  if (/^bar/.test(kind)) {
    const across = /<c:barDir val="bar"/.test(plot);
    ch.type = across ? "column" : stacked ? "stacked" : "bar";
    if (across && stacked) ch.stacked = true;
  } else if (/^line/.test(kind)) ch.type = "line";
  else if (/^area/.test(kind)) { ch.type = "area"; if (stacked) ch.stacked = true; }
  else if (/^(pie|doughnut)/.test(kind)) ch.type = "pie";
  else ch.type = "scatter";
  // the range: every cell the series read, on one sheet
  let g = null;
  for (const m of plot.matchAll(/<c:f>([\s\S]*?)<\/c:f>/g)) {
    for (const part of unesc(m[1]).replace(/^\(|\)$/g, "").split(",")) {
      const r = /^(?:'(?:[^']|'')+'|[^!]+)!(.+)$/.exec(part.trim());
      const q = parseRange(r ? r[1] : part);
      if (!q) continue;
      g = g ? { r1: Math.min(g.r1, q.r1), c1: Math.min(g.c1, q.c1), r2: Math.max(g.r2, q.r2), c2: Math.max(g.c2, q.c2) } : q;
    }
  }
  if (!g) return null;
  ch.range = rangeText(g);
  const t = /<c:title>([\s\S]*?)<\/c:title>/.exec(xml.replace(/<c:plotArea\b[\s\S]*?<\/c:plotArea>/, ""))?.[1];
  if (t) { const words = [...t.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((x) => unesc(x[1])).join(""); if (words) ch.title = words; }
  if (!/<c:legend>|<c:legend\b/.test(xml)) ch.legend = false;
  return ch;
}
